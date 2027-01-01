package dammv2

import (
	"context"
	"fmt"
	"math/big"
	"slices"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// RemoveAllLiquidityAndClosePositionParams are the parameters of
// [Client.RemoveAllLiquidityAndClosePosition].
type RemoveAllLiquidityAndClosePositionParams struct {
	// Owner has to hold the position's NFT. It gets the tokens, the rewards and
	// the rent.
	PositionParams
	// MinAmountA and MinAmountB are the least to accept for the liquidity.
	MinAmountA, MinAmountB uint64
	// Vestings are the position's vesting accounts, to unlock what they have
	// released first.
	Vestings []solana.PublicKey
	// SkipReward gives up a reward when its vault is frozen, which would
	// otherwise keep the position from closing.
	SkipReward bool
}

// RemoveAllLiquidityAndClosePosition builds the claim of a position's fees and
// rewards, the removal of its liquidity and its close. Owner's wrapped SOL
// account is closed at the end.
func (c *Client) RemoveAllLiquidityAndClosePosition(ctx context.Context, params RemoveAllLiquidityAndClosePositionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	accounts, instructions, err := c.liquidate(ctx, call, params)
	if err != nil {
		return nil, err
	}
	return slices.Concat(accounts.open, instructions, accounts.close), nil
}

// MergePositionParams are the parameters of [Client.MergePosition].
type MergePositionParams struct {
	// Position is the one to empty and close.
	RemoveAllLiquidityAndClosePositionParams
	// Target gets the liquidity. It is in the same pool.
	Target Position
	// TargetNFTAccount holds Target's NFT. It defaults like NFTAccount.
	TargetNFTAccount solana.PublicKey
	// MaxAmountA and MaxAmountB are the most to deposit into Target.
	MaxAmountA, MaxAmountB uint64
}

// MergePosition builds the close of a position, as in
// [Client.RemoveAllLiquidityAndClosePosition], and the deposit of the tokens
// that its liquidity returned into another position.
func (c *Client) MergePosition(ctx context.Context, params MergePositionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	target, err := PositionParams{
		Pool:       call.Pool,
		Position:   params.Target,
		NFTAccount: params.TargetNFTAccount,
		Owner:      call.Owner,
		Payer:      call.Payer,
	}.resolve()
	if err != nil {
		return nil, err
	}
	if target.Position.Address == call.Position.Address {
		return nil, fmt.Errorf("%w: position %s cannot be merged into itself", ErrInvalidParameter, call.Position.Address)
	}
	accounts, instructions, err := c.liquidate(ctx, call, params.RemoveAllLiquidityAndClosePositionParams)
	if err != nil {
		return nil, err
	}
	if liquidity := TotalLiquidity(call.Position.Data); liquidity.Sign() > 0 {
		fees, err := c.FetchTransferFees(ctx, call.Pool.Data)
		if err != nil {
			return nil, err
		}
		deposit, err := quoteRedeposit(call.Pool.Data, liquidity, fees)
		if err != nil {
			return nil, err
		}
		add, err := target.addLiquidity(accounts, deposit.LiquidityDelta, params.MaxAmountA, params.MaxAmountB)
		if err != nil {
			return nil, err
		}
		instructions = append(instructions, add)
	}
	return slices.Concat(accounts.open, instructions, accounts.close), nil
}

// quoteRedeposit computes the liquidity that the tokens from removing liquidity
// are enough for, once they have left the pool.
func quoteRedeposit(pool cpamm.Pool, liquidity *big.Int, fees TransferFees) (LiquidityQuote, error) {
	// Without transfer fees, the quote is what leaves the pool.
	removed, err := QuoteWithdraw(pool, liquidity, TransferFees{})
	if err != nil {
		return LiquidityQuote{}, err
	}
	receivedA, err := fees.TokenA.CalculatePostFeeAmount(removed.AmountA)
	if err != nil {
		return LiquidityQuote{}, err
	}
	receivedB, err := fees.TokenB.CalculatePostFeeAmount(removed.AmountB)
	if err != nil {
		return LiquidityQuote{}, err
	}
	// The price of a compounding pool comes from its reserves.
	if CollectFeeMode(pool.CollectFeeMode) == CollectFeeModeCompounding {
		pool.TokenAAmount -= removed.AmountA
		pool.TokenBAmount -= removed.AmountB
		rest := new(big.Int).Sub(pool.Liquidity.BigInt(), liquidity)
		if pool.Liquidity, err = toU128("pool liquidity", rest); err != nil {
			return LiquidityQuote{}, err
		}
	}
	return QuoteDepositMax(pool, receivedA, receivedB, fees)
}

// liquidate builds the instructions that empty and close a position. The
// returned accounts are the owner's, to open before and close after them.
func (c *Client) liquidate(ctx context.Context, call positionCall, params RemoveAllLiquidityAndClosePositionParams) (pairAccounts, []solana.Instruction, error) {
	pool := call.Pool.Data
	accounts, err := openPairAccounts(poolTokens(pool), call.Payer, call.Owner, 0, 0)
	if err != nil {
		return pairAccounts{}, nil, err
	}
	var instructions []solana.Instruction
	if len(params.Vestings) > 0 {
		refresh, err := c.refreshVesting(ctx, call, params.Vestings)
		if err != nil {
			return pairAccounts{}, nil, err
		}
		instructions = append(instructions, refresh)
	}
	claim, err := call.claimPositionFee(accounts)
	if err != nil {
		return pairAccounts{}, nil, err
	}
	instructions = append(instructions, claim)
	// The program rejects a removal from a position without liquidity.
	if TotalLiquidity(call.Position.Data).Sign() > 0 {
		remove, err := call.removeAllLiquidity(accounts, params.MinAmountA, params.MinAmountB)
		if err != nil {
			return pairAccounts{}, nil, err
		}
		instructions = append(instructions, remove)
	}
	closesSOL := len(accounts.close) > 0
	for index := range uint8(numRewards) {
		if !hasClaimableReward(pool, call.Position.Data, index) {
			continue
		}
		reward := pool.RewardInfos[index]
		account, create, err := openRewardAccount(call.Payer, call.Owner, reward)
		if err != nil {
			return pairAccounts{}, nil, err
		}
		claim, err := call.claimReward(account, index, params.SkipReward)
		if err != nil {
			return pairAccounts{}, nil, err
		}
		instructions = append(instructions, create, claim)
		if reward.Mint == solana.WrappedSol && !closesSOL {
			accounts.close = append(accounts.close, closeTokenAccount(account, call.Owner, call.Owner))
			closesSOL = true
		}
	}
	closePosition, err := call.closePosition()
	if err != nil {
		return pairAccounts{}, nil, err
	}
	return accounts, append(instructions, closePosition), nil
}

// hasClaimableReward tells if a reward can still pay out to a position. A
// position cannot be closed before it has claimed such a reward.
func hasClaimableReward(pool cpamm.Pool, position cpamm.Position, index uint8) bool {
	reward, own := pool.RewardInfos[index], position.RewardInfos[index]
	if reward.Initialized == 0 {
		return false
	}
	ended := reward.RewardDurationEnd <= reward.LastUpdateTime
	return !ended || own.RewardPendings != 0 || own.RewardPerTokenCheckpoint != reward.RewardPerTokenStored
}
