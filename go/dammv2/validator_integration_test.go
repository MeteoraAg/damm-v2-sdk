//go:build integration

package dammv2_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"math/rand/v2"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	bin "github.com/gagliardetto/binary"
	"github.com/gagliardetto/solana-go"
	associatedtokenaccount "github.com/gagliardetto/solana-go/programs/associated-token-account"
	"github.com/gagliardetto/solana-go/programs/system"
	"github.com/gagliardetto/solana-go/programs/token"
	token2022 "github.com/gagliardetto/solana-go/programs/token-2022"
	"github.com/gagliardetto/solana-go/rpc"

	"github.com/MeteoraAg/damm-v2-sdk/go/cpamm"
	"github.com/MeteoraAg/damm-v2-sdk/go/dammv2"
)

// The tests share one local validator that runs the program from
// tests/fixtures.
var (
	validatorRPC *rpc.Client
	client       *dammv2.Client
	bank         = solana.NewWallet().PrivateKey
)

const (
	programFixture = "../../tests/fixtures/cp_amm.so"
	mintDecimals   = 6
	startingTokens = 1_000_000_000_000_000
)

func TestMain(m *testing.M) {
	os.Exit(runWithValidator(m))
}

func runWithValidator(m *testing.M) int {
	dir, err := os.MkdirTemp("", "dammv2-validator-")
	if err != nil {
		panic(err)
	}
	defer os.RemoveAll(dir)
	accounts := filepath.Join(dir, "accounts")
	if err := writeGenesisAccounts(accounts); err != nil {
		panic(err)
	}
	// The validator takes the port after the RPC one for websockets.
	port, err := freePorts(4)
	if err != nil {
		panic(err)
	}
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	var output bytes.Buffer
	validator := exec.CommandContext(ctx, "solana-test-validator",
		"--ledger", filepath.Join(dir, "ledger"),
		"--mint", bank.PublicKey().String(),
		"--rpc-port", fmt.Sprint(port),
		"--faucet-port", fmt.Sprint(port+2),
		"--gossip-port", fmt.Sprint(port+3),
		"--bpf-program", cpamm.ProgramID.String(), programFixture,
		"--account-dir", accounts,
		"--quiet",
	)
	validator.Stdout, validator.Stderr = &output, &output
	if err := validator.Start(); err != nil {
		panic(fmt.Errorf("start solana-test-validator: %w", err))
	}
	exited := make(chan struct{})
	go func() {
		_ = validator.Wait()
		stop()
		close(exited)
	}()
	defer func() {
		stop()
		<-exited
	}()

	validatorRPC = rpc.New(fmt.Sprintf("http://127.0.0.1:%d", port))
	client = dammv2.NewClient(validatorRPC)
	if err := waitUntilReady(ctx); err != nil {
		panic(fmt.Errorf("%w\n%s", err, &output))
	}
	return m.Run()
}

// freePorts returns the first of count free ports in a row.
func freePorts(count int) (int, error) {
	for range 100 {
		first := 20_000 + rand.IntN(20_000)
		if areFree(first, count) {
			return first, nil
		}
	}
	return 0, errors.New("no free ports")
}

func areFree(first, count int) bool {
	for port := first; port < first+count; port++ {
		listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
		if err != nil {
			return false
		}
		defer listener.Close()
	}
	return true
}

func waitUntilReady(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	for {
		slot, err := validatorRPC.GetSlot(ctx, rpc.CommitmentConfirmed)
		if err == nil && slot > 0 {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("the validator did not start: %w", err)
		case <-time.After(200 * time.Millisecond):
		}
	}
}

type genesisAccount struct {
	address, owner solana.PublicKey
	data           []byte
}

func writeGenesisAccounts(dir string) error {
	if err := os.Mkdir(dir, 0o755); err != nil {
		return err
	}
	for _, account := range genesisAccounts() {
		content, err := json.Marshal(map[string]any{
			"pubkey": account.address,
			"account": map[string]any{
				"lamports":   solana.LAMPORTS_PER_SOL,
				"data":       []any{account.data, "base64"},
				"owner":      account.owner,
				"executable": false,
				"rentEpoch":  0,
				"space":      len(account.data),
			},
		})
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(dir, account.address.String()+".json"), content, 0o644); err != nil {
			return err
		}
	}
	return nil
}

// newWallet returns a wallet with SOL.
func newWallet(t *testing.T) solana.PrivateKey {
	t.Helper()
	wallet := solana.NewWallet().PrivateKey
	send(t, bank, []solana.Instruction{
		system.NewTransferInstruction(100*solana.LAMPORTS_PER_SOL, bank.PublicKey(), wallet.PublicKey()).Build(),
	})
	return wallet
}

// createMint creates a mint that owner controls and gives owner tokens of it.
// With a fee, it is a Token-2022 mint that charges fee on transfers.
func createMint(t *testing.T, owner solana.PrivateKey, fee *token2022.TransferFee) solana.PublicKey {
	t.Helper()
	mint := solana.NewWallet().PrivateKey
	address := mint.PublicKey()
	authority := owner.PublicKey()
	program, size := solana.TokenProgramID, uint64(token.MINT_SIZE)
	var extensions []solana.Instruction
	if fee != nil {
		// A mint with a transfer fee config.
		program, size = solana.Token2022ProgramID, 278
		extensions = append(extensions, token2022.NewInitializeTransferFeeConfigInstruction(
			nil, nil, fee.TransferFeeBasisPoints, fee.MaximumFee, address).Build())
	}
	rent, err := validatorRPC.GetMinimumBalanceForRentExemption(t.Context(), size, rpc.CommitmentConfirmed)
	if err != nil {
		t.Fatal(err)
	}
	account, _, err := solana.FindAssociatedTokenAddressWithProgram(authority, address, program)
	if err != nil {
		t.Fatal(err)
	}
	instructions := []solana.Instruction{system.NewCreateAccountInstruction(rent, size, program, authority, address).Build()}
	instructions = append(instructions, extensions...)
	for _, instruction := range []solana.Instruction{
		token.NewInitializeMint2Instruction(mintDecimals, authority, authority, address).Build(),
		associatedtokenaccount.NewCreateIdempotentInstructionWithTokenProgram(authority, authority, address, program).Build(),
		token.NewMintToInstruction(startingTokens, address, account, authority, nil).Build(),
	} {
		instructions = append(instructions, withTokenProgram(t, instruction, program))
	}
	send(t, owner, instructions, mint)
	return address
}

// withTokenProgram points an instruction that both token programs have at
// program.
func withTokenProgram(t *testing.T, instruction solana.Instruction, program solana.PublicKey) solana.Instruction {
	t.Helper()
	if instruction.ProgramID() != solana.TokenProgramID {
		return instruction
	}
	data, err := instruction.Data()
	if err != nil {
		t.Fatal(err)
	}
	return solana.NewInstruction(program, instruction.Accounts(), data)
}

// send runs instructions in one transaction, which payer and signers sign.
func send(t *testing.T, payer solana.PrivateKey, instructions []solana.Instruction, signers ...solana.PrivateKey) solana.Signature {
	t.Helper()
	signature, err := trySend(t, payer, instructions, signers...)
	if err != nil {
		t.Fatal(err)
	}
	return signature
}

func trySend(t *testing.T, payer solana.PrivateKey, instructions []solana.Instruction, signers ...solana.PrivateKey) (solana.Signature, error) {
	t.Helper()
	ctx := t.Context()
	blockhash, err := validatorRPC.GetLatestBlockhash(ctx, rpc.CommitmentConfirmed)
	if err != nil {
		return solana.Signature{}, err
	}
	transaction, err := solana.NewTransaction(instructions, blockhash.Value.Blockhash, solana.TransactionPayer(payer.PublicKey()))
	if err != nil {
		return solana.Signature{}, err
	}
	keys := append(signers, payer)
	if _, err := transaction.Sign(func(address solana.PublicKey) *solana.PrivateKey {
		for i := range keys {
			if keys[i].PublicKey() == address {
				return &keys[i]
			}
		}
		return nil
	}); err != nil {
		return solana.Signature{}, err
	}
	signature, err := validatorRPC.SendTransactionWithOpts(ctx, transaction, rpc.TransactionOpts{PreflightCommitment: rpc.CommitmentConfirmed})
	if err != nil {
		return solana.Signature{}, err
	}
	for {
		statuses, err := validatorRPC.GetSignatureStatuses(ctx, false, signature)
		if err != nil {
			return signature, err
		}
		if status := statuses.Value[0]; status != nil && status.ConfirmationStatus != rpc.ConfirmationStatusProcessed {
			if status.Err != nil {
				return signature, fmt.Errorf("transaction %s failed: %v", signature, status.Err)
			}
			return signature, nil
		}
		select {
		case <-ctx.Done():
			return signature, ctx.Err()
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// readEvent decodes the event of type T that a transaction emitted.
func readEvent[T any](t *testing.T, signature solana.Signature, discriminator []byte) T {
	t.Helper()
	transaction, err := validatorRPC.GetTransaction(t.Context(), signature, &rpc.GetTransactionOpts{
		Commitment: rpc.CommitmentConfirmed,
		Encoding:   solana.EncodingBase64,
	})
	if err != nil {
		t.Fatal(err)
	}
	// Anchor emits an event as an instruction to the program itself, behind a
	// tag of 8 bytes.
	const tagSize = 8
	var event T
	for _, inner := range transaction.Meta.InnerInstructions {
		for _, instruction := range inner.Instructions {
			if len(instruction.Data) < tagSize || !bytes.HasPrefix(instruction.Data[tagSize:], discriminator) {
				continue
			}
			if err := bin.NewBorshDecoder(instruction.Data[tagSize:]).Decode(&event); err != nil {
				t.Fatal(err)
			}
			return event
		}
	}
	t.Fatalf("transaction %s has no %T", signature, event)
	return event
}

func tokenBalance(t *testing.T, owner, mint, program solana.PublicKey) uint64 {
	t.Helper()
	address, _, err := solana.FindAssociatedTokenAddressWithProgram(owner, mint, program)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := validatorRPC.GetAccountInfoWithOpts(t.Context(), address, &rpc.GetAccountInfoOpts{Commitment: rpc.CommitmentConfirmed})
	if err != nil {
		t.Fatal(err)
	}
	var account token2022.Account
	if err := bin.NewBinDecoder(raw.GetBinary()).Decode(&account); err != nil {
		t.Fatal(err)
	}
	return account.Amount
}

func solBalance(t *testing.T, address solana.PublicKey) uint64 {
	t.Helper()
	balance, err := validatorRPC.GetBalance(t.Context(), address, rpc.CommitmentConfirmed)
	if err != nil {
		t.Fatal(err)
	}
	return balance.Value
}

func fetchPool(t *testing.T, address solana.PublicKey) dammv2.Pool {
	t.Helper()
	pool, err := client.FetchPool(t.Context(), address)
	if err != nil {
		t.Fatal(err)
	}
	return pool
}

func fetchPosition(t *testing.T, address solana.PublicKey) dammv2.Position {
	t.Helper()
	position, err := client.FetchPosition(t.Context(), address)
	if err != nil {
		t.Fatal(err)
	}
	return position
}

// createPool creates a custom pool with 1,000 tokens on each side and returns it
// with its first position. change can adjust the parameters.
func createPool(t *testing.T, creator solana.PrivateKey, mintA, mintB solana.PublicKey, change func(*dammv2.CreateCustomPoolParams)) (dammv2.Pool, dammv2.Position) {
	t.Helper()
	nft := solana.NewWallet().PrivateKey
	params := dammv2.CreateCustomPoolParams{
		NewPoolParams: dammv2.NewPoolParams{
			Creator:         creator.PublicKey(),
			PositionNFTMint: nft.PublicKey(),
			TokenAMint:      mintA,
			TokenBMint:      mintB,
		},
		PoolSettings: dammv2.PoolSettings{
			PoolFees:       dammv2.PoolFees{BaseFee: dammv2.BaseFee{CliffFeeNumerator: dammv2.FeeDenominator / 100}},
			ActivationType: dammv2.ActivationTypeTimestamp,
		},
	}
	if change != nil {
		change(&params)
	}
	quote, err := dammv2.QuoteNewPool(dammv2.QuoteNewPoolParams{
		CollectFeeMode: params.CollectFeeMode,
		AmountA:        1_000_000_000,
		AmountB:        1_000_000_000,
		SqrtMinPrice:   params.SqrtMinPrice,
		SqrtMaxPrice:   params.SqrtMaxPrice,
	})
	if err != nil {
		t.Fatal(err)
	}
	params.InitSqrtPrice, params.LiquidityDelta = quote.InitSqrtPrice, quote.LiquidityDelta
	pool, err := client.CreateCustomPool(t.Context(), params)
	if err != nil {
		t.Fatal(err)
	}
	send(t, creator, pool.Instructions, nft)
	return fetchPool(t, pool.Pool), fetchPosition(t, pool.Position)
}

func sqrtPriceRange() (sqrtMinPrice, sqrtMaxPrice *big.Int) {
	return new(big.Int).Lsh(big.NewInt(1), 63), new(big.Int).Lsh(big.NewInt(1), 65)
}
