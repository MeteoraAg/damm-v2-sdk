use ruint::aliases::U256;

use crate::PoolError;

pub trait SafeMath<T>: Sized {
    fn safe_add(self, rhs: Self) -> Result<Self, PoolError>;
    fn safe_sub(self, rhs: Self) -> Result<Self, PoolError>;
    fn safe_mul(self, rhs: Self) -> Result<Self, PoolError>;
    fn safe_div(self, rhs: Self) -> Result<Self, PoolError>;
    fn safe_shl(self, offset: T) -> Result<Self, PoolError>;
}

macro_rules! checked_impl {
    ($t:ty, $offset:ty) => {
        impl SafeMath<$offset> for $t {
            fn safe_add(self, v: $t) -> Result<$t, PoolError> {
                self.checked_add(v).ok_or(PoolError::MathOverflow)
            }

            fn safe_sub(self, v: $t) -> Result<$t, PoolError> {
                self.checked_sub(v).ok_or(PoolError::MathOverflow)
            }

            fn safe_mul(self, v: $t) -> Result<$t, PoolError> {
                self.checked_mul(v).ok_or(PoolError::MathOverflow)
            }

            fn safe_div(self, v: $t) -> Result<$t, PoolError> {
                self.checked_div(v).ok_or(PoolError::MathOverflow)
            }

            fn safe_shl(self, v: $offset) -> Result<$t, PoolError> {
                self.checked_shl(v).ok_or(PoolError::MathOverflow)
            }
        }
    };
}

checked_impl!(u64, u32);
checked_impl!(u128, u32);
checked_impl!(U256, usize);
