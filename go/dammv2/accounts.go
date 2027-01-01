package dammv2

import (
	"context"
	"fmt"
	"slices"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// UserPosition is a position and the token account that holds its NFT.
type UserPosition struct {
	Position
	NFTAccount solana.PublicKey
}

// UserPoolPosition is a position together with its pool.
type UserPoolPosition struct {
	UserPosition
	Pool Pool
}

// FetchConfig reads a config.
func (c *Client) FetchConfig(ctx context.Context, address solana.PublicKey) (Config, error) {
	return fetchAccount[cpamm.Config](ctx, c, address)
}

// FetchConfigs reads configs, in the order of addresses.
func (c *Client) FetchConfigs(ctx context.Context, addresses ...solana.PublicKey) ([]Config, error) {
	return fetchAccounts[cpamm.Config](ctx, c, addresses)
}

// FetchAllConfigs reads every config of the program.
func (c *Client) FetchAllConfigs(ctx context.Context) ([]Config, error) {
	return fetchProgramAccounts[cpamm.Config](ctx, c, cpamm.ConfigDiscriminator)
}

// FetchStaticConfigs reads the configs that anyone can create a pool with and
// that fix all of its parameters.
func (c *Client) FetchStaticConfigs(ctx context.Context) ([]Config, error) {
	configs, err := c.FetchAllConfigs(ctx)
	if err != nil {
		return nil, err
	}
	return slices.DeleteFunc(configs, func(config Config) bool {
		return config.Data.ConfigType != 0 || !config.Data.VaultConfigKey.IsZero() || !config.Data.PoolCreatorAuthority.IsZero()
	}), nil
}

// FetchPool reads a pool.
func (c *Client) FetchPool(ctx context.Context, address solana.PublicKey) (Pool, error) {
	return fetchAccount[cpamm.Pool](ctx, c, address)
}

// FetchPools reads pools, in the order of addresses.
func (c *Client) FetchPools(ctx context.Context, addresses ...solana.PublicKey) ([]Pool, error) {
	return fetchAccounts[cpamm.Pool](ctx, c, addresses)
}

// FetchAllPools reads every pool of the program.
func (c *Client) FetchAllPools(ctx context.Context) ([]Pool, error) {
	return fetchProgramAccounts[cpamm.Pool](ctx, c, cpamm.PoolDiscriminator)
}

// FetchPoolsByTokenA reads the pools whose token A is mint.
func (c *Client) FetchPoolsByTokenA(ctx context.Context, mint solana.PublicKey) ([]Pool, error) {
	return fetchProgramAccounts[cpamm.Pool](ctx, c, cpamm.PoolDiscriminator, matchKey(poolTokenAMintOffset, mint))
}

// FetchPoolsByTokenB reads the pools whose token B is mint.
func (c *Client) FetchPoolsByTokenB(ctx context.Context, mint solana.PublicKey) ([]Pool, error) {
	return fetchProgramAccounts[cpamm.Pool](ctx, c, cpamm.PoolDiscriminator, matchKey(poolTokenBMintOffset, mint))
}

// FetchPoolsByToken reads the pools that trade mint.
func (c *Client) FetchPoolsByToken(ctx context.Context, mint solana.PublicKey) ([]Pool, error) {
	asTokenA, err := c.FetchPoolsByTokenA(ctx, mint)
	if err != nil {
		return nil, err
	}
	asTokenB, err := c.FetchPoolsByTokenB(ctx, mint)
	if err != nil {
		return nil, err
	}
	return append(asTokenA, asTokenB...), nil
}

// FetchPosition reads a position.
func (c *Client) FetchPosition(ctx context.Context, address solana.PublicKey) (Position, error) {
	return fetchAccount[cpamm.Position](ctx, c, address)
}

// FetchPositions reads positions, in the order of addresses.
func (c *Client) FetchPositions(ctx context.Context, addresses ...solana.PublicKey) ([]Position, error) {
	return fetchAccounts[cpamm.Position](ctx, c, addresses)
}

// FetchAllPositions reads every position of the program.
func (c *Client) FetchAllPositions(ctx context.Context) ([]Position, error) {
	return fetchProgramAccounts[cpamm.Position](ctx, c, cpamm.PositionDiscriminator)
}

// FetchPositionsByPool reads every position in a pool.
func (c *Client) FetchPositionsByPool(ctx context.Context, pool solana.PublicKey) ([]Position, error) {
	return fetchProgramAccounts[cpamm.Position](ctx, c, cpamm.PositionDiscriminator, matchKey(positionPoolOffset, pool))
}

// FetchPositionsByOwner reads the positions whose NFT owner holds, the one with
// the most liquidity first.
func (c *Client) FetchPositionsByOwner(ctx context.Context, owner solana.PublicKey) ([]UserPosition, error) {
	conf, opts := c.token2022Accounts()
	accounts, err := c.rpc.GetTokenAccountsByOwner(ctx, owner, conf, opts)
	if err != nil {
		return nil, fmt.Errorf("fetch token accounts of owner %s: %w", owner, err)
	}
	return c.fetchNFTPositions(ctx, accounts.Value)
}

// FetchPositionsByDelegate reads the positions whose NFT is delegated to
// delegate, the one with the most liquidity first.
func (c *Client) FetchPositionsByDelegate(ctx context.Context, delegate solana.PublicKey) ([]UserPosition, error) {
	conf, opts := c.token2022Accounts()
	accounts, err := c.rpc.GetTokenAccountsByDelegate(ctx, delegate, conf, opts)
	if err != nil {
		return nil, fmt.Errorf("fetch token accounts of delegate %s: %w", delegate, err)
	}
	return c.fetchNFTPositions(ctx, accounts.Value)
}

// FilterPositionsByPool returns the positions that are in pool.
func FilterPositionsByPool(positions []UserPosition, pool solana.PublicKey) []UserPosition {
	return slices.DeleteFunc(slices.Clone(positions), func(p UserPosition) bool {
		return p.Data.Pool != pool
	})
}

// FetchPoolsOfPositions reads the pool of each position, in the same order.
func (c *Client) FetchPoolsOfPositions(ctx context.Context, positions []UserPosition) ([]UserPoolPosition, error) {
	var addresses []solana.PublicKey
	seen := make(map[solana.PublicKey]bool)
	for _, position := range positions {
		if !seen[position.Data.Pool] {
			seen[position.Data.Pool] = true
			addresses = append(addresses, position.Data.Pool)
		}
	}
	pools, err := c.FetchPools(ctx, addresses...)
	if err != nil {
		return nil, err
	}
	byAddress := make(map[solana.PublicKey]Pool, len(pools))
	for _, pool := range pools {
		byAddress[pool.Address] = pool
	}
	result := make([]UserPoolPosition, len(positions))
	for i, position := range positions {
		result[i] = UserPoolPosition{UserPosition: position, Pool: byAddress[position.Data.Pool]}
	}
	return result, nil
}

// FetchVestingsByPosition reads the vestings of a position.
func (c *Client) FetchVestingsByPosition(ctx context.Context, position solana.PublicKey) ([]Vesting, error) {
	return fetchProgramAccounts[cpamm.Vesting](ctx, c, cpamm.VestingDiscriminator, matchKey(vestingPositionOffset, position))
}

func (c *Client) token2022Accounts() (*rpc.GetTokenAccountsConfig, *rpc.GetTokenAccountsOpts) {
	return &rpc.GetTokenAccountsConfig{ProgramId: &solana.Token2022ProgramID},
		&rpc.GetTokenAccountsOpts{Commitment: c.commitment, Encoding: solana.EncodingBase64}
}

// fetchNFTPositions reads the positions among tokenAccounts. Other tokens with a
// balance of 1 are skipped, since no position has their mint.
func (c *Client) fetchNFTPositions(ctx context.Context, tokenAccounts []*rpc.TokenAccount) ([]UserPosition, error) {
	var addresses, nftAccounts []solana.PublicKey
	for _, tokenAccount := range tokenAccounts {
		nft, err := decodeTokenAccount(tokenAccount.Pubkey, &tokenAccount.Account)
		if err != nil {
			return nil, err
		}
		if nft.Amount != 1 {
			continue
		}
		address, err := FindPositionAddress(nft.Mint)
		if err != nil {
			return nil, err
		}
		addresses = append(addresses, address)
		nftAccounts = append(nftAccounts, tokenAccount.Pubkey)
	}
	accounts, err := c.fetchRaw(ctx, addresses)
	if err != nil {
		return nil, err
	}
	var positions []UserPosition
	for i, account := range accounts {
		if isEmpty(account) {
			continue
		}
		position, err := decodeAccount[cpamm.Position](addresses[i], account)
		if err != nil {
			return nil, err
		}
		positions = append(positions, UserPosition{Position: position, NFTAccount: nftAccounts[i]})
	}
	slices.SortStableFunc(positions, func(a, b UserPosition) int {
		return TotalLiquidity(b.Data).Cmp(TotalLiquidity(a.Data))
	})
	return positions, nil
}

func (c *Client) fetchRaw(ctx context.Context, addresses []solana.PublicKey) ([]*rpc.Account, error) {
	accounts := make([]*rpc.Account, 0, len(addresses))
	for batch := range slices.Chunk(addresses, maxMultipleAccounts) {
		result, err := c.rpc.GetMultipleAccountsWithOpts(ctx, batch, &rpc.GetMultipleAccountsOpts{
			Commitment: c.commitment,
			Encoding:   solana.EncodingBase64,
		})
		if err != nil {
			return nil, fmt.Errorf("fetch accounts: %w", err)
		}
		accounts = append(accounts, result.Value...)
	}
	return accounts, nil
}

func fetchAccount[T any](ctx context.Context, c *Client, address solana.PublicKey) (Account[T], error) {
	accounts, err := fetchAccounts[T](ctx, c, []solana.PublicKey{address})
	if err != nil {
		return Account[T]{}, err
	}
	return accounts[0], nil
}

func fetchAccounts[T any](ctx context.Context, c *Client, addresses []solana.PublicKey) ([]Account[T], error) {
	raw, err := c.fetchRaw(ctx, addresses)
	if err != nil {
		return nil, err
	}
	accounts := make([]Account[T], len(raw))
	for i, account := range raw {
		if accounts[i], err = decodeAccount[T](addresses[i], account); err != nil {
			return nil, err
		}
	}
	return accounts, nil
}

func fetchProgramAccounts[T any](ctx context.Context, c *Client, discriminator []byte, filters ...rpc.RPCFilter) ([]Account[T], error) {
	raw, err := c.rpc.GetProgramAccountsWithOpts(ctx, cpamm.ProgramID, &rpc.GetProgramAccountsOpts{
		Commitment: c.commitment,
		Encoding:   solana.EncodingBase64,
		Filters: append([]rpc.RPCFilter{{
			Memcmp: &rpc.RPCFilterMemcmp{Offset: 0, Bytes: discriminator},
		}}, filters...),
	})
	if err != nil {
		return nil, fmt.Errorf("fetch program accounts: %w", err)
	}
	accounts := make([]Account[T], len(raw))
	for i, keyed := range raw {
		if accounts[i], err = decodeAccount[T](keyed.Pubkey, keyed.Account); err != nil {
			return nil, err
		}
	}
	return accounts, nil
}

func decodeAccount[T any](address solana.PublicKey, raw *rpc.Account) (Account[T], error) {
	account := Account[T]{Address: address}
	if isEmpty(raw) {
		return account, fmt.Errorf("%w: %s", ErrAccountNotFound, address)
	}
	if raw.Owner != cpamm.ProgramID {
		return account, fmt.Errorf("account %s is owned by %s, not by the DAMM v2 program", address, raw.Owner)
	}
	if err := bin.NewBorshDecoder(raw.Data.GetBinary()).Decode(&account.Data); err != nil {
		return account, fmt.Errorf("decode account %s: %w", address, err)
	}
	return account, nil
}

func decodeTokenAccount(address solana.PublicKey, raw *rpc.Account) (token2022.Account, error) {
	var account token2022.Account
	if isEmpty(raw) {
		return account, fmt.Errorf("%w: token account %s", ErrAccountNotFound, address)
	}
	if err := bin.NewBinDecoder(raw.Data.GetBinary()).Decode(&account); err != nil {
		return account, fmt.Errorf("decode token account %s: %w", address, err)
	}
	return account, nil
}

// isEmpty tells if an address has no account. One that was only sent lamports
// has none yet.
func isEmpty(account *rpc.Account) bool {
	return account == nil || len(account.Data.GetBinary()) == 0
}

func matchKey(offset uint64, key solana.PublicKey) rpc.RPCFilter {
	return rpc.RPCFilter{Memcmp: &rpc.RPCFilterMemcmp{Offset: offset, Bytes: key[:]}}
}
