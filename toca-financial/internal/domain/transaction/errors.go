package transaction

import "errors"

var (
	ErrTransactionAlreadyExists  = errors.New("transaction already exists")
	ErrInvalidStatusTransition   = errors.New("invalid transaction status transition")
	ErrBatchOperationKeyRequired = errors.New("batch operation/idempotency key is required")
	ErrBatchValidation           = errors.New("batch validation failed")
	ErrConcurrentModification    = errors.New("transaction was modified concurrently")
)
