package dammv2

import (
	"github.com/gagliardetto/solana-go"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// Account is a program account and the address it was read from.
type Account[T any] struct {
	Address solana.PublicKey
	Data    T
}

type (
	Config   = Account[cpamm.Config]
	Pool     = Account[cpamm.Pool]
	Position = Account[cpamm.Position]
	Vesting  = Account[cpamm.Vesting]
)

// ActivationType is the unit of a pool's activation point and fee schedule.
type ActivationType uint8

const (
	ActivationTypeSlot ActivationType = iota
	ActivationTypeTimestamp
)

// CollectFeeMode is the token that a pool collects its fees in.
type CollectFeeMode uint8

const (
	CollectFeeModeBothToken CollectFeeMode = iota
	CollectFeeModeOnlyB
	// CollectFeeModeCompounding collects in token B and adds a share of the
	// fee to the pool's liquidity.
	CollectFeeModeCompounding
)

// PoolStatus tells if a pool takes swaps.
type PoolStatus uint8

const (
	PoolStatusEnable PoolStatus = iota
	PoolStatusDisable
)

// SwapMode is how a swap treats its amount.
type SwapMode uint8

const (
	SwapModeExactIn SwapMode = iota
	// SwapModePartialFill takes as much of the input as the pool can fill
	// before its price leaves the range.
	SwapModePartialFill
	SwapModeExactOut
)
