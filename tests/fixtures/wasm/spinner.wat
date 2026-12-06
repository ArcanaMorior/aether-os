;; A module that never returns: the worker must kill it, not the tab.
(module
  (import "env" "memory" (memory 1 4))
  (func (export "run") (result i32)
    (loop $forever (br $forever))
    (i32.const 0))
)
