package dammv2_test

import (
	"testing"

	bin "github.com/gagliardetto/binary"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

func TestConfigAllows(t *testing.T) {
	tests := []struct {
		name       string
		permission uint64
		want       bool
	}{
		{"none", 0, false},
		{"skip mint validation", 1, true},
		{"another permission", 2, false},
		{"skip mint validation and another", 3, true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			config := cpamm.Config{Permission: bin.Uint128{Lo: test.permission}}
			if got := dammv2.ConfigAllows(config, dammv2.ConfigPermissionSkipMintValidation); got != test.want {
				t.Errorf("ConfigAllows = %t, want %t", got, test.want)
			}
		})
	}
}
