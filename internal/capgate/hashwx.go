// Package capgate implements the Cap v2 HashWX challenge and single-use grants
// for phone authentication. Only the bundled, pinned verification code runs
// here. All proof-of-work runs in the visitor's browser.
package capgate

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/binary"
	"errors"
	"math"
	"strconv"
	"sync"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
)

// The same unmodified module as @cap.js/wasm 0.0.8 and capjs-core 0.1.25.
// See THIRD-PARTY-LICENSES.md for provenance and the corresponding source.
//
//go:embed hashwx.wasm
var hashwxWasm []byte

// Cap's default HashWX parameters. Never accept cost or work factors from a request.
const (
	parts         = 4
	perPart       = 1_000_000 / parts
	noncesPerHash = 65_536
)

type verifier struct {
	mu             sync.Mutex
	mod            api.Module
	handle         uint64
	seedPtr        uint32
	makeHash, exec api.Function
}

var loadVerifier = sync.OnceValues(func() (*verifier, error) {
	ctx := context.Background()
	runtime := wazero.NewRuntimeWithConfig(ctx, wazero.NewRuntimeConfig().WithMemoryLimitPages(320))
	mod, err := runtime.InstantiateWithConfig(ctx, hashwxWasm, wazero.NewModuleConfig().WithStartFunctions("_initialize"))
	if err != nil {
		_ = runtime.Close(ctx)
		return nil, err
	}
	handle, err := mod.ExportedFunction("hashwx_alloc").Call(ctx, 0)
	if err != nil || len(handle) != 1 || handle[0] == 0 {
		_ = runtime.Close(ctx)
		return nil, errors.New("cannot initialize HashWX")
	}
	ptr, err := mod.ExportedFunction("hashwx_seed").Call(ctx, handle[0])
	if err != nil || len(ptr) != 1 {
		_ = runtime.Close(ctx)
		return nil, errors.New("cannot initialize HashWX seed")
	}
	return &verifier{mod: mod, handle: handle[0], seedPtr: uint32(ptr[0]),
		makeHash: mod.ExportedFunction("hashwx_make"), exec: mod.ExportedFunction("hashwx_exec")}, nil
})

// One instance has one mutable seed buffer. Only the constant-cost check of an
// already claimed challenge enters this critical section, never network I/O.
func (v *verifier) hash(ctx context.Context, challenge [32]byte, nonce uint64) (uint64, error) {
	var input [40]byte
	copy(input[:], challenge[:])
	binary.LittleEndian.PutUint64(input[32:], nonce/noncesPerHash)
	seed := sha256.Sum256(input[:])
	v.mu.Lock()
	defer v.mu.Unlock()
	if !v.mod.Memory().Write(v.seedPtr, seed[:]) {
		return 0, errors.New("invalid HashWX seed buffer")
	}
	if _, err := v.makeHash.Call(ctx, v.handle, uint64(v.seedPtr)); err != nil {
		return 0, err
	}
	result, err := v.exec.Call(ctx, v.handle, nonce)
	if err != nil {
		return 0, err
	}
	return result[0], nil
}

func verify(ctx context.Context, token string, solutions []Solution) error {
	if len(solutions) != parts {
		return ErrInvalid
	}
	v, err := loadVerifier()
	if err != nil {
		return err
	}
	for i, s := range solutions {
		if len(s.Nonce) > 20 {
			return ErrInvalid
		}
		n, err := strconv.ParseUint(s.Nonce, 10, 64)
		if err != nil {
			return ErrInvalid
		}
		h, err := v.hash(ctx, partSeed(token, i), n)
		if err != nil {
			return err
		}
		if h > math.MaxUint64/perPart {
			return ErrInvalid
		}
	}
	return nil
}
