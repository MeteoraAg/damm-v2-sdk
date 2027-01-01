package dammv2

import (
	"context"
	"fmt"

	"github.com/gagliardetto/solana-go"
	associatedtokenaccount "github.com/gagliardetto/solana-go/programs/associated-token-account"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
)

// tokenPair is the two tokens of a pool.
type tokenPair struct {
	mintA, mintB       solana.PublicKey
	programA, programB solana.PublicKey
}

func poolTokens(pool cpamm.Pool) tokenPair {
	return tokenPair{
		mintA:    pool.TokenAMint,
		mintB:    pool.TokenBMint,
		programA: tokenProgram(pool.TokenAFlag),
		programB: tokenProgram(pool.TokenBFlag),
	}
}

// pairAccounts is a wallet's token accounts for a pair. open has to run before
// the instructions that use them and close after.
type pairAccounts struct {
	tokenA, tokenB solana.PublicKey
	open, close    []solana.Instruction
}

// openPairAccounts returns owner's associated token accounts for a pair. They
// are created when missing, paid for by payer. For native SOL, the lamports of
// that side are wrapped first, and the account is closed back to SOL at the end.
func openPairAccounts(pair tokenPair, payer, owner solana.PublicKey, lamportsA, lamportsB uint64) (pairAccounts, error) {
	var accounts pairAccounts
	for _, side := range []struct {
		mint, program solana.PublicKey
		lamports      uint64
		address       *solana.PublicKey
	}{
		{pair.mintA, pair.programA, lamportsA, &accounts.tokenA},
		{pair.mintB, pair.programB, lamportsB, &accounts.tokenB},
	} {
		address, create, err := openTokenAccount(payer, owner, side.mint, side.program)
		if err != nil {
			return pairAccounts{}, err
		}
		*side.address = address
		accounts.open = append(accounts.open, create)
		if side.mint != solana.WrappedSol {
			continue
		}
		if side.lamports > 0 {
			accounts.open = append(accounts.open, wrapSOL(owner, address, side.lamports)...)
		}
		accounts.close = append(accounts.close, closeTokenAccount(address, owner, owner))
	}
	return accounts, nil
}

// openReceiverAccounts is openPairAccounts for tokens that owner sends to
// receiver. Only the receiver can close its account, so another wallet than
// owner gets wrapped SOL.
func openReceiverAccounts(pair tokenPair, payer, owner, receiver solana.PublicKey) (pairAccounts, error) {
	accounts, err := openPairAccounts(pair, payer, receiver, 0, 0)
	if receiver != owner {
		accounts.close = nil
	}
	return accounts, err
}

// openTokenAccount returns owner's associated token account for mint and the
// instruction that creates it when it does not exist.
func openTokenAccount(payer, owner, mint, program solana.PublicKey) (solana.PublicKey, solana.Instruction, error) {
	address, _, err := solana.FindAssociatedTokenAddressWithProgram(owner, mint, program)
	if err != nil {
		return solana.PublicKey{}, nil, err
	}
	create, err := associatedtokenaccount.NewCreateIdempotentInstructionWithTokenProgram(payer, owner, mint, program).ValidateAndBuild()
	return address, create, err
}

func wrapSOL(from, account solana.PublicKey, lamports uint64) []solana.Instruction {
	return []solana.Instruction{
		system.NewTransferInstruction(lamports, from, account).Build(),
		token.NewSyncNativeInstruction(account).Build(),
	}
}

func closeTokenAccount(account, destination, owner solana.PublicKey) solana.Instruction {
	return token.NewCloseAccountInstruction(account, destination, owner, nil).Build()
}

// tokenProgram returns the program behind a token flag of a pool.
func tokenProgram(flag uint8) solana.PublicKey {
	if flag == 0 {
		return solana.TokenProgramID
	}
	return solana.Token2022ProgramID
}

// mintInfo is what the program has to be told about a mint.
type mintInfo struct {
	address, program solana.PublicKey
	// badge is the account that allows a mint with extensions that the program
	// does not take from everyone. It is zero for a mint without one.
	badge solana.PublicKey
}

func (c *Client) fetchMints(ctx context.Context, mints ...solana.PublicKey) ([]mintInfo, error) {
	addresses := make([]solana.PublicKey, 0, 3*len(mints))
	for _, mint := range mints {
		badge, err := FindTokenBadgeAddress(mint)
		if err != nil {
			return nil, err
		}
		legacyBadge, err := FindLegacyTokenBadgeAddress(mint)
		if err != nil {
			return nil, err
		}
		addresses = append(addresses, mint, badge, legacyBadge)
	}
	accounts, err := c.fetchRaw(ctx, addresses)
	if err != nil {
		return nil, err
	}
	infos := make([]mintInfo, len(mints))
	for i, mint := range mints {
		account, badge, legacyBadge := accounts[3*i], accounts[3*i+1], accounts[3*i+2]
		if isEmpty(account) {
			return nil, fmt.Errorf("%w: mint %s", ErrAccountNotFound, mint)
		}
		if account.Owner != solana.TokenProgramID && account.Owner != solana.Token2022ProgramID {
			return nil, fmt.Errorf("%w: %s is not a mint", ErrInvalidParameter, mint)
		}
		infos[i] = mintInfo{address: mint, program: account.Owner}
		switch {
		case !isEmpty(badge) && badge.Owner == AccessRegistryProgramID:
			infos[i].badge = addresses[3*i+1]
		case !isEmpty(legacyBadge) && legacyBadge.Owner == cpamm.ProgramID:
			infos[i].badge = addresses[3*i+2]
		}
	}
	return infos, nil
}

// badgeAccounts returns the badges of mints, in order, or nothing when none has
// one. The program ID stands in for a missing badge.
func badgeAccounts(mints ...mintInfo) solana.AccountMetaSlice {
	var accounts solana.AccountMetaSlice
	found := false
	for _, mint := range mints {
		badge := mint.badge
		if badge.IsZero() {
			badge = cpamm.ProgramID
		} else {
			found = true
		}
		accounts.Append(solana.Meta(badge))
	}
	if !found {
		return nil
	}
	return accounts
}
