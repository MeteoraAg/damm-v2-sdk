package dammv2

import (
	"fmt"

	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// DelegatePermission is a set of what a position's delegate may do. Combine
// permissions with |.
type DelegatePermission uint32

const (
	DelegatePermissionAddLiquidity DelegatePermission = 1 << iota
	DelegatePermissionRemoveLiquidity
	// DelegatePermissionRemoveLiquidityToOwner lets the delegate remove
	// liquidity only into the owner's token accounts.
	DelegatePermissionRemoveLiquidityToOwner
	DelegatePermissionClaimPositionFee
	// DelegatePermissionClaimPositionFeeToOwner lets the delegate claim fees
	// only into the owner's token accounts.
	DelegatePermissionClaimPositionFeeToOwner
	DelegatePermissionClaimReward
	// DelegatePermissionClaimRewardToOwner lets the delegate claim rewards only
	// into the owner's token accounts.
	DelegatePermissionClaimRewardToOwner
	DelegatePermissionLockPosition

	allDelegatePermissions = DelegatePermissionLockPosition<<1 - 1
)

// UpdateDelegatePermissionParams are the parameters of
// [Client.UpdateDelegatePermission].
type UpdateDelegatePermissionParams struct {
	// PositionParams name the position. Its Owner holds the NFT and signs.
	PositionParams
	// Delegate becomes the delegate of the position's NFT, in place of any
	// before it.
	Delegate solana.PublicKey
	// Permission replaces what was granted before. 0 takes everything away.
	Permission DelegatePermission
}

// UpdateDelegatePermission builds the choice of a position's delegate and of
// what it may do.
func (c *Client) UpdateDelegatePermission(params UpdateDelegatePermissionParams) ([]solana.Instruction, error) {
	call, err := params.resolve()
	if err != nil {
		return nil, err
	}
	if params.Delegate.IsZero() {
		return nil, fmt.Errorf("%w: delegate is not set", ErrInvalidParameter)
	}
	if params.Permission > allDelegatePermissions {
		return nil, fmt.Errorf("%w: unknown delegate permission in %b", ErrInvalidParameter, params.Permission)
	}
	// The delegate is never given the NFT itself, so the approved amount is 0.
	approve, err := token2022.NewApproveInstruction(0, call.NFTAccount, params.Delegate, call.Owner, nil).ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	update, err := cpamm.NewUpdateDelegatePermissionInstructionBuilder().
		SetPermission(uint32(params.Permission)).
		SetPositionAccount(call.Position.Address).
		SetPositionNftAccountAccount(call.NFTAccount).
		SetOwnerAccount(call.Owner).
		SetEventAuthorityAccount(call.eventAuthority).
		SetProgramAccount(cpamm.ProgramID).
		ValidateAndBuild()
	if err != nil {
		return nil, err
	}
	return []solana.Instruction{approve, update}, nil
}
