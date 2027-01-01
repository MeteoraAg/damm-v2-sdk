package dammv2

import "errors"

var (
	ErrAccountNotFound       = errors.New("account not found")
	ErrInvalidParameter      = errors.New("invalid parameter")
	ErrSwapDisabled          = errors.New("swap is disabled")
	ErrInsufficientLiquidity = errors.New("insufficient liquidity")
	ErrPriceRangeViolation   = errors.New("price range is violated")
	ErrMathOverflow          = errors.New("math overflow")
)
