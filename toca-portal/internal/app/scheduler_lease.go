package app

// tryBegin/finish form a process-local lease. They deliberately do not claim
// to solve cross-replica coordination; a production deployment should back
// the same state with a database lease or queue lock.
func (s *Scheduler) tryBegin(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inFlight == nil {
		s.inFlight = make(map[string]struct{})
	}
	if _, exists := s.inFlight[id]; exists {
		return false
	}
	s.inFlight[id] = struct{}{}
	return true
}

func (s *Scheduler) finish(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.inFlight, id)
}
