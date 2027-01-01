package dammv2

import (
	"context"
	"fmt"
	"slices"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

const (
	claimWrappedSOLSeed = "cp-amm-claim-wsol"
	tokenAccountSize    = 165
)

// ClaimPositionFeeParams are the parameters of [Client.ClaimPositionFee].
type ClaimPositionFeeParams struct {
	PositionParams
	// Receiver gets the fees. It defaults to Owner, which gets SOL for a SOL
	// side. Another wallet gets wrapped SOL, unless ReceiveSOL is set.
	Receiver solana.PublicKey
	// ReceiveSOL pays a Receiver that is not Owner in SOL, through a temporary
	// wrapped SOL account of Owner. The account's rent, which Payer funds, goes
	// to Receiver too. Leave it off for a delegate that may only claim to the
	// position's owner.
	ReceiveSOL bool
}

// ClaimPositionFee builds the claim of a position's trading fees. When Owner
// receives SOL, its wrapped SOL account is closed, and any balance it held
// arrives as SOL.
func (c *Client) ClaimPositionFee(ctx context.Context, params ClaimPositionFeeParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	receiver := params.Receiver
	if receiver.IsZero() {
		receiver = call.Owner
	}
	pair := poolTokens(call.Pool.Data)
	var accounts pairAccounts
	if params.ReceiveSOL && receiver != call.Owner {
		accounts, err = c.openSOLReceiverAccounts(ctx, pair, call.Payer, call.Owner, receiver)
	} else {
		accounts, err = openReceiverAccounts(pair, call.Payer, call.Owner, receiver)
	}
	if err != nil {
		return nil, err
	}
	claim, err := call.claimPositionFee(accounts)
	if err != nil {
		return nil, err
	}
	return slices.Concat(accounts.open, []solana.Instruction{claim}, accounts.close), nil
}

// openSOLReceiverAccounts is openReceiverAccounts with a temporary wrapped SOL
// account of owner for the SOL side, which is closed to receiver.
func (c *Client) openSOLReceiverAccounts(ctx context.Context, pair tokenPair, payer, owner, receiver solana.PublicKey) (pairAccounts, error) {
	var accounts pairAccounts
	for _, side := range []struct {
		mint, program solana.PublicKey
		address       *solana.PublicKey
	}{
		{pair.mintA, pair.programA, &accounts.tokenA},
		{pair.mintB, pair.programB, &accounts.tokenB},
	} {
		if side.mint != solana.WrappedSol {
			address, create, err := openTokenAccount(payer, receiver, side.mint, side.program)
			if err != nil {
				return pairAccounts{}, err
			}
			*side.address = address
			accounts.open = append(accounts.open, create)
			continue
		}
		address, err := solana.CreateWithSeed(owner, claimWrappedSOLSeed, solana.TokenProgramID)
		if err != nil {
			return pairAccounts{}, err
		}
		rent, err := c.rpc.GetMinimumBalanceForRentExemption(ctx, tokenAccountSize, c.commitment)
		if err != nil {
			return pairAccounts{}, fmt.Errorf("fetch rent of a token account: %w", err)
		}
		*side.address = address
		// Anyone can send lamports to the address, which would make creating
		// the account in one instruction fail.
		accounts.open = append(accounts.open,
			system.NewTransferInstruction(rent, payer, address).Build(),
			system.NewAllocateWithSeedInstruction(owner, claimWrappedSOLSeed, tokenAccountSize, solana.TokenProgramID, address, owner).Build(),
			token.NewInitializeAccount3Instruction(owner, address, solana.WrappedSol).Build(),
		)
		accounts.close = append(accounts.close, closeTokenAccount(address, receiver, owner))
	}
	return accounts, nil
}

// ClaimRewardParams are the parameters of [Client.ClaimReward].
type ClaimRewardParams struct {
	PositionParams
	RewardIndex uint8
	// SkipReward gives up the reward when its vault is frozen, instead of
	// failing.
	SkipReward bool
	// Receiver gets the reward. It defaults to Owner, which gets SOL for a SOL
	// reward. Another wallet gets wrapped SOL.
	Receiver solana.PublicKey
}

// ClaimReward builds the claim of one of a position's rewards. When Owner
// receives SOL, its wrapped SOL account is closed, and any balance it held
// arrives as SOL.
func (c *Client) ClaimReward(params ClaimRewardParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	reward, err := poolReward(call.Pool.Data, params.RewardIndex)
	if err != nil {
		return nil, err
	}
	receiver := params.Receiver
	if receiver.IsZero() {
		receiver = call.Owner
	}
	account, create, err := openRewardAccount(call.Payer, receiver, reward)
	if err != nil {
		return nil, err
	}
	claim, err := call.claimReward(account, params.RewardIndex, params.SkipReward)
	if err != nil {
		return nil, err
	}
	instructions := []solana.Instruction{create, claim}
	if reward.Mint == solana.WrappedSol && receiver == call.Owner {
		instructions = append(instructions, closeTokenAccount(account, receiver, receiver))
	}
	return instructions, nil
}

// poolReward returns an initialized reward of a pool.
func poolReward(pool cpamm.Pool, index uint8) (cpamm.RewardInfo, error) {
	if int(index) >= numRewards {
		return cpamm.RewardInfo{}, fmt.Errorf("%w: reward index %d is out of range", ErrInvalidParameter, index)
	}
	reward := pool.RewardInfos[index]
	if reward.Initialized == 0 {
		return cpamm.RewardInfo{}, fmt.Errorf("%w: reward %d is not initialized", ErrInvalidParameter, index)
	}
	return reward, nil
}

// openRewardAccount is openTokenAccount for the token of a reward.
func openRewardAccount(payer, owner solana.PublicKey, reward cpamm.RewardInfo) (solana.PublicKey, solana.Instruction, error) {
	return openTokenAccount(payer, owner, reward.Mint, tokenProgram(reward.RewardTokenFlag))
}
