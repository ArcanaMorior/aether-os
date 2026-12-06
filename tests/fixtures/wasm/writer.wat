;; A module that writes one file through the host ABI.
;; The memory is imported so the *host* owns it — and its maximum is the quota.
(module
  (import "env" "memory" (memory 1 4))
  (import "env" "fs_write" (func $fs_write (param i32 i32 i32 i32) (result i32)))
  (data (i32.const 0) "/notes/from-wasm.md")
  (data (i32.const 64) "written by wasm\n")
  (func (export "run") (result i32)
    (call $fs_write
      (i32.const 0) (i32.const 19)
      (i32.const 64) (i32.const 16))
  )
)
