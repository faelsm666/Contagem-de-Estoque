# Security Specification — ContaEstoque Pro

## 1. Data Invariants
1. **User PII Isolation**: `/users/{userId}` contains `email` and is readable/writable ONLY by `request.auth.uid == userId` with verified email.
2. **Workspace Master Gate**: Every subcollection (`addresses`, `products`, `lots`, `counts`) under `/workspaces/{workspaceId}` verifies parent workspace ownership via `get(/databases/$(database)/documents/workspaces/$(workspaceId)).data.ownerId == request.auth.uid` on single-document operations (`get`, `create`, `update`, `delete`).
3. **Catalog & Count Integrity**: All catalog codes (`code`, `sku`, `lotCode`, `addressCode`, `productSku`) must match strict uppercase/alphanumeric patterns (`^[A-Z0-9\-_]+$`), quantities must be positive numbers (`quantity > 0`), and `createdAt`/`updatedAt` must equal `request.time`.
4. **Immutable Ownership & Temporal Fields**: `createdAt`, `createdByUid`, `countedByUid`, `workspaceOwnerId`, and `localId` cannot be reassigned after creation.
5. **No Blanket List Queries**: `allow list` never uses `get()` or `exists()` and strictly filters on `resource.data.workspaceOwnerId == request.auth.uid`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/workspaces/ws_1/counts/c1`.
2. Unverified email user attempting to create a workspace or count.
3. Cross-tenant PII read on `/users/victim_uid` by another signed-in user.
4. Cross-tenant count creation under `/workspaces/victim_ws/counts/c1` with spoofed `workspaceOwnerId`.
5. Shadow field injection (`isAdmin: true` or `extraField: "hack"`) on `CatalogProduct` create.
6. Shadow key update (`affectedKeys` including `workspaceOwnerId` or `createdAt`) on `InventoryCount` update.
7. ID poisoning attack using a 200-char or invalid-char document ID (`/workspaces/ws_1/counts/bad$id!`).
8. Negative or zero quantity (`quantity: -5` or `quantity: 0`) on `InventoryCount`.
9. Lowercase/whitespace typo bypass (`addressCode: "rua a 01"`) violating strict catalog regex `^[A-Z0-9\-_]+$`.
10. Client-forged `createdAt` timestamp not equal to `request.time`.
11. Unbounded/oversized description string (`productDescription` > 200 chars) on `InventoryCount`.
12. Blanket `list` query on `/workspaces/victim_ws/counts` without matching `workspaceOwnerId`.
