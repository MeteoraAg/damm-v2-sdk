package dammv2

import "github.com/MeteoraAg/damm-v2-sdk/go/cpamm"

// ConfigPermission is a set of the things that a config allows on top of the
// usual rules.
type ConfigPermission uint64

// ConfigPermissionSkipMintValidation lets pools of a config have mints that
// would otherwise need a token badge.
const ConfigPermissionSkipMintValidation ConfigPermission = 1 << 0

// ConfigAllows tells if a config has all of permission.
func ConfigAllows(config cpamm.Config, permission ConfigPermission) bool {
	return ConfigPermission(config.Permission.Lo)&permission == permission
}
