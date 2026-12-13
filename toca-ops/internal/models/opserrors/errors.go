package opserrors

import "errors"

// ErrConcurrentModification indicates a stale read lost an optimistic CAS check under row lock.
var ErrConcurrentModification = errors.New("o registro foi alterado concorrentemente. Atualize os dados antes de tentar novamente")
