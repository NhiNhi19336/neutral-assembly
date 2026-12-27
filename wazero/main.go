// @_x · Copyright 2026 Lê Nguyễn Tuệ Nhi
// SPDX-License-Identifier: Apache-2.0
//
// Chạy tệp .wasm trên wazero (máy WebAssembly viết bằng Go), in kết quả từng bit cho chay.js so với Node.
// Runs .wasm files on wazero (a WebAssembly runtime written in Go) and prints raw bits for chay.js to compare with Node.
//
//	wazero-atx compiler|interpreter < việc.json      mỗi việc ra một dòng JSON / one JSON line per job
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"strconv"
	"strings"

	"github.com/tetratelabs/wazero"
	"github.com/tetratelabs/wazero/api"
	"github.com/tetratelabs/wazero/imports/wasi_snapshot_preview1"
	"github.com/tetratelabs/wazero/sys"
)

type job struct {
	Name    string
	Wasm    []byte     // base64 trong JSON / base64 in JSON
	Calls   [][]string // [hàm, bit của từng đối...], số không dấu / [function, argument bits...], unsigned
	Args    []string   // đối số WASI / WASI arguments
	Stdin   []byte
	Fresh   bool     // mỗi lệnh gọi một bản chạy mới, kèm băm bộ nhớ sau lệnh gọi / a new instance per call, with a memory hash after each call
	Exact   string   // Fresh: hàm có tên chứa chữ này thì băm nguyên bit / functions whose name contains this are hashed bit for bit
	Start   bool     // chạy _start như chương trình WASI / run _start as a WASI program
	Globals []string // biến toàn cục xuất cần đọc lúc cuối / exported globals to read at the end
}

type result struct {
	Name    string            `json:"name"`
	Calls   []string          `json:"calls"`   // "bit,bit" hay "trap loại" / or "trap kind"
	Globals map[string]string `json:"globals"` // biến toàn cục xuất / exported globals
	Memory  string            `json:"memory"`  // sha256 của cả bộ nhớ lúc cuối / of the whole final memory
	Host    []string          `json:"host"`    // các lần gọi hàm nhập moi.in_so / calls to the import moi.in_so
	Stdout  []byte            `json:"stdout"`
	Stderr  []byte            `json:"stderr"`
	Exit    uint32            `json:"exit"`
	Error   string            `json:"error"` // không nạp được / failed to load
}

// NaN: đặc tả cho máy chọn bit, nên chỉ ghi "nan" / the spec leaves NaN bits to the runtime.
func show(v uint64, t api.ValueType) string {
	switch t {
	case api.ValueTypeI32:
		v = uint64(uint32(v))
	case api.ValueTypeF32:
		v = uint64(uint32(v))
		if f := api.DecodeF32(v); f != f {
			return "nan"
		}
	case api.ValueTypeF64:
		if math.IsNaN(api.DecodeF64(v)) {
			return "nan"
		}
	}
	return strconv.FormatUint(v, 10)
}

var traps = [][2]string{{"integer divide by zero", "div0"}, {"integer overflow", "overflow"}, {"invalid conversion to integer", "overflow"},
	{"out of bounds memory access", "oob"}, {"unreachable", "unreachable"}, {"invalid table access", "table"},
	{"indirect call type mismatch", "signature"}, {"stack overflow", "stack"}}

func trap(err error) string {
	for _, t := range traps {
		if strings.Contains(err.Error(), t[0]) {
			return "trap " + t[1]
		}
	}
	return "LỖI: " + err.Error()
}

func call(ctx context.Context, m api.Module, c []string) string {
	f, args := m.ExportedFunction(c[0]), make([]uint64, len(c)-1)
	for i, s := range c[1:] {
		v, err := strconv.ParseUint(s, 10, 64)
		if err != nil {
			panic(err) // chay.js viết sai / a bug in chay.js
		}
		args[i] = v
	}
	res, err := f.Call(ctx, args...)
	if err != nil {
		return trap(err)
	}
	s := make([]string, len(res))
	for i, v := range res {
		s[i] = show(v, f.Definition().ResultTypes()[i])
	}
	return strings.Join(s, ",")
}

// nan: ô 4 byte nào là NaN thì đổi về một NaN chung trước khi băm / each 4-byte NaN becomes one common NaN before hashing
func hash(mem api.Memory, nan bool) string {
	v, _ := mem.Read(0, mem.Size())
	b := bytes.Clone(v)
	for i := 0; nan && i < len(b); i += 4 {
		if binary.LittleEndian.Uint32(b[i:])&0x7fffffff > 0x7f800000 {
			binary.LittleEndian.PutUint32(b[i:], 0x7fc00000)
		}
	}
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

func run(ctx context.Context, cfg wazero.RuntimeConfig, j job) (out result) {
	out = result{Name: j.Name, Calls: []string{}, Host: []string{}, Globals: map[string]string{}}
	rt := wazero.NewRuntimeWithConfig(ctx, cfg)
	defer rt.Close(ctx)
	wasi_snapshot_preview1.MustInstantiate(ctx, rt)
	_, err := rt.NewHostModuleBuilder("moi").NewFunctionBuilder().
		WithFunc(func(x int32) { out.Host = append(out.Host, fmt.Sprint(x)) }).Export("in_so").Instantiate(ctx)
	if err != nil {
		out.Error = err.Error()
		return
	}
	var stdout, stderr bytes.Buffer
	mc := wazero.NewModuleConfig().WithArgs(j.Args...).WithStdin(bytes.NewReader(j.Stdin)).WithStdout(&stdout).WithStderr(&stderr).
		WithSysWalltime().WithSysNanotime().WithSysNanosleep().WithStartFunctions()
	if j.Start {
		mc = mc.WithStartFunctions("_start")
	}
	code, err := rt.CompileModule(ctx, j.Wasm)
	if err != nil {
		out.Error = err.Error()
		return
	}
	m, err := rt.InstantiateModule(ctx, code, mc)
	defer func() { out.Stdout, out.Stderr = stdout.Bytes(), stderr.Bytes() }()
	if exit := (*sys.ExitError)(nil); errors.As(err, &exit) {
		out.Exit = exit.ExitCode()
		return
	} else if err != nil {
		out.Error = err.Error()
		return
	}
	if j.Start {
		return
	}
	for i, c := range j.Calls {
		if j.Fresh && i > 0 {
			_ = m.Close(ctx)
			if m, err = rt.InstantiateModule(ctx, code, mc); err != nil {
				out.Error = err.Error()
				return
			}
		}
		s := call(ctx, m, c)
		if j.Fresh {
			s += " " + hash(m.Memory(), j.Exact == "" || !strings.Contains(c[0], j.Exact))
		}
		out.Calls = append(out.Calls, s)
	}
	for _, d := range j.Globals {
		g := m.ExportedGlobal(d)
		out.Globals[d] = show(g.Get(), g.Type())
	}
	if mem := m.Memory(); mem != nil {
		out.Memory = hash(mem, j.Fresh)
	}
	return
}

func main() {
	cfg := map[string]wazero.RuntimeConfig{"compiler": wazero.NewRuntimeConfigCompiler(), "interpreter": wazero.NewRuntimeConfigInterpreter()}[os.Args[1]]
	var jobs []job
	if err := json.NewDecoder(os.Stdin).Decode(&jobs); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(2)
	}
	enc := json.NewEncoder(os.Stdout)
	for _, j := range jobs {
		_ = enc.Encode(run(context.Background(), cfg, j))
	}
}
