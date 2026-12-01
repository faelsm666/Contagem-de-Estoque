// Security rules TDD specification for the Dirty Dozen payloads defined in security_spec.md.
// Run against the Firebase Emulator Suite when @firebase/rules-unit-testing is configured.

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unauthenticated access to counts', path: '/workspaces/ws_alice/counts/c1', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified email creating workspace', path: '/workspaces/ws_unverified', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Cross-tenant PII read on /users/alice', path: '/users/alice', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Cross-tenant write with spoofed workspaceOwnerId', path: '/workspaces/ws_alice/counts/c2', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Shadow field injection (isAdmin: true) on product create', path: '/workspaces/ws_alice/products/p1', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Immutable field mutation (createdAt / countedByUid) on update', path: '/workspaces/ws_alice/counts/c1', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Path variable ID poisoning (invalid characters)', path: '/workspaces/ws_alice/counts/bad$id', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Negative or zero quantity on InventoryCount', path: '/workspaces/ws_alice/counts/c3', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Malformed addressCode with spaces/lowercase', path: '/workspaces/ws_alice/counts/c4', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Client-forged createdAt != request.time', path: '/workspaces/ws_alice/counts/c5', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Oversized string (>200 chars) in productDescription', path: '/workspaces/ws_alice/counts/c6', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Cross-tenant collection list query', path: '/workspaces/ws_alice/counts', expected: 'PERMISSION_DENIED' },
] as const;
