// Package dammv2 is a client for the Meteora DAMM v2 program.
//
// A [Client] reads pools, positions, configs and vestings, and builds the
// instructions that create and trade against them. Builders send nothing: each
// returns the instructions in the order they have to run, token accounts and SOL
// wrapping included, for the caller to sign and send.
//
// Quotes are computed offline from a [Pool] that was read earlier.
//
// The generated types and single instructions are in package cpamm.
package dammv2
