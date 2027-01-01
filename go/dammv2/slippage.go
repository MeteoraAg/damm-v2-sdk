package dammv2

import "fmt"

// MaxWithSlippage returns the most to pay for something quoted at amount.
func MaxWithSlippage(amount uint64, slippageBps uint16) (uint64, error) {
	if err := checkSlippage(slippageBps); err != nil {
		return 0, err
	}
	return mulDivU64(amount, BasisPointMax+uint64(slippageBps), BasisPointMax, roundDown)
}

// MinWithSlippage returns the least to accept for something quoted at amount.
func MinWithSlippage(amount uint64, slippageBps uint16) (uint64, error) {
	if err := checkSlippage(slippageBps); err != nil {
		return 0, err
	}
	return mulDivU64(amount, BasisPointMax-uint64(slippageBps), BasisPointMax, roundDown)
}

func checkSlippage(bps uint16) error {
	if bps > BasisPointMax {
		return fmt.Errorf("%w: slippage of %d bps is over 100%%", ErrInvalidParameter, bps)
	}
	return nil
}
