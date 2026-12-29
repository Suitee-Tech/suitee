package events

import "errors"

// PermanentError marks a handler failure that cannot succeed on retry
// (for example, a 4xx validation error from an external provider).
// RabbitMQEventBus routes these errors straight to the DLQ without consuming
// retry attempts.
type PermanentError struct {
	Err error
}

func (e *PermanentError) Error() string {
	if e == nil || e.Err == nil {
		return "permanent event error"
	}
	return e.Err.Error()
}

func (e *PermanentError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

// IsPermanent reports true so consumers using errors.As against the
// interface work even if wrapped across packages.
func (e *PermanentError) IsPermanent() bool {
	return true
}

// MarkPermanent wraps err so event consumers dead-letter it immediately.
func MarkPermanent(err error) error {
	if err == nil {
		return nil
	}
	return &PermanentError{Err: err}
}

// IsPermanent returns true if err or any wrapped error declares itself
// permanent (non-retryable).
func IsPermanent(err error) bool {
	var p interface{ IsPermanent() bool }
	return errors.As(err, &p) && p.IsPermanent()
}
