package dammv2

import (
	"context"

	"github.com/gagliardetto/solana-go"
	"github.com/gagliardetto/solana-go/rpc"
)

// RPC is the part of [rpc.Client] that the client calls.
type RPC interface {
	GetMultipleAccountsWithOpts(ctx context.Context, accounts []solana.PublicKey, opts *rpc.GetMultipleAccountsOpts) (*rpc.GetMultipleAccountsResult, error)
	GetProgramAccountsWithOpts(ctx context.Context, program solana.PublicKey, opts *rpc.GetProgramAccountsOpts) (rpc.GetProgramAccountsResult, error)
	GetTokenAccountsByOwner(ctx context.Context, owner solana.PublicKey, conf *rpc.GetTokenAccountsConfig, opts *rpc.GetTokenAccountsOpts) (*rpc.GetTokenAccountsResult, error)
	GetTokenAccountsByDelegate(ctx context.Context, delegate solana.PublicKey, conf *rpc.GetTokenAccountsConfig, opts *rpc.GetTokenAccountsOpts) (*rpc.GetTokenAccountsResult, error)
	GetMinimumBalanceForRentExemption(ctx context.Context, size uint64, commitment rpc.CommitmentType) (uint64, error)
}

// Client reads DAMM v2 accounts and builds DAMM v2 instructions. It is safe for
// concurrent use when its RPC is.
type Client struct {
	rpc        RPC
	commitment rpc.CommitmentType
}

// Option configures a [Client].
type Option func(*Client)

// WithCommitment sets the commitment of every read. The default is confirmed.
func WithCommitment(commitment rpc.CommitmentType) Option {
	return func(c *Client) { c.commitment = commitment }
}

// NewClient returns a client that reads through rpcClient.
func NewClient(rpcClient RPC, opts ...Option) *Client {
	c := &Client{rpc: rpcClient, commitment: rpc.CommitmentConfirmed}
	for _, opt := range opts {
		opt(c)
	}
	return c
}
