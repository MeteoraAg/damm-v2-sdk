package dammv2

import (
	"fmt"

	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// SplitAccounts name the two positions of a split. They have to be in the same
// pool.
type SplitAccounts struct {
	// PositionParams name the position that gives. Its Owner holds the NFT and
	// signs.
	PositionParams
	// To is the position that receives.
	To Position
	// ToNFTAccount defaults to the account that To's NFT was minted to.
	ToNFTAccount solana.PublicKey
	// ToOwner holds To's NFT and signs. It defaults to Owner.
	ToOwner solana.PublicKey
}

// SplitPositionParams are the parameters of [Client.SplitPosition].
type SplitPositionParams struct {
	SplitAccounts
	// Numerator over [SplitPositionDenominator] is the share that moves.
	Numerator uint32
}

// SplitPosition builds the move of a share of everything in a position to
// another one: its liquidity, locked or not, and its pending fees and rewards.
// The program does not split a position that has vesting accounts this way.
func (c *Client) SplitPosition(params SplitPositionParams) ([]solana.Instruction, error) {
	from, to, err := params.resolveSplit()
	if err != nil {
		return nil, err
	}
	if params.Numerator == 0 || params.Numerator > SplitPositionDenominator {
		return nil, fmt.Errorf("%w: split numerator %d is not between 1 and %d",
			ErrInvalidParameter, params.Numerator, SplitPositionDenominator)
	}
	split, err := cpamm.NewSplitPosition2InstructionBuilder().
		SetNumerator(params.Numerator).
		SetPoolAccount(from.Pool.Address).
		SetFirstPositionAccount(from.Position.Address).
		SetFirstPositionNftAccountAccount(from.NFTAccount).
		SetSecondPositionAccount(to.Position.Address).
		SetSecondPositionNftAccountAccount(to.NFTAccount).
		SetFirstOwnerAccount(from.Owner).
		SetSecondOwnerAccount(to.Owner).
		SetEventAuthorityAccount(from.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{split}, nil
}

// SplitPositionBySharesParams are the parameters of
// [Client.SplitPositionByShares].
type SplitPositionBySharesParams struct {
	SplitAccounts
	// Percentages are the share of each part that moves, from 0 to 100.
	Percentages cpamm.SplitPositionParameters
}

// SplitPositionByShares builds the move of parts of a position to another one,
// with a percentage for each part.
func (c *Client) SplitPositionByShares(params SplitPositionBySharesParams) ([]solana.Instruction, error) {
	from, to, err := params.resolveSplit()
	if err != nil {
		return nil, err
	}
	p := params.Percentages
	var highest uint8
	for _, percentage := range []uint8{
		p.UnlockedLiquidityPercentage,
		p.PermanentLockedLiquidityPercentage,
		p.FeeAPercentage,
		p.FeeBPercentage,
		p.Reward0Percentage,
		p.Reward1Percentage,
		p.InnerVestingLiquidityPercentage,
	} {
		highest = max(highest, percentage)
	}
	if highest == 0 || highest > 100 {
		return nil, fmt.Errorf("%w: split percentages have to be at most 100 and not all 0", ErrInvalidParameter)
	}
	split, err := cpamm.NewSplitPositionInstructionBuilder().
		SetParams(p).
		SetPoolAccount(from.Pool.Address).
		SetFirstPositionAccount(from.Position.Address).
		SetFirstPositionNftAccountAccount(from.NFTAccount).
		SetSecondPositionAccount(to.Position.Address).
		SetSecondPositionNftAccountAccount(to.NFTAccount).
		SetFirstOwnerAccount(from.Owner).
		SetSecondOwnerAccount(to.Owner).
		SetEventAuthorityAccount(from.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{split}, nil
}

func (a SplitAccounts) resolveSplit() (from, to positionCall, err error) {
	if from, err = a.resolve(); err != nil {
		return from, to, err
	}
	owner := a.ToOwner
	if owner.IsZero() {
		owner = from.Owner
	}
	to, err = PositionParams{Pool: a.Pool, Position: a.To, NFTAccount: a.ToNFTAccount, Owner: owner}.resolve()
	return from, to, err
}
