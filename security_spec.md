# Firestore Security Specification — ISP OLT & Billing Sync

## 1. Data Invariants

1. **Identity & Verification Invariant**: Every client read and write operation requires `request.auth != null`. Every write requires `request.auth.token.email_verified == true`.
2. **Ownership Invariant**: Every record in `synced_customers`, `warm_reboot_schedules`, `fiber_health_alerts`, and `speed_test_results` MUST declare `ownerUid == request.auth.uid` on create, and `ownerUid` + `createdAt` are immutable across updates.
3. **PII Isolation Invariant**: `users/{userId}` (email, displayName) and `synced_customers/{customerId}` (mobile, address) restrict both `get` and `list` exclusively to `ownerUid == request.auth.uid` or `isAdmin()`. Blanket `isSignedIn()` reads and client-side query delegation are strictly forbidden.
4. **Role Escalation Prevention**: Users creating `/users/{userId}` can only set `role == 'operator'` and cannot mutate `role` on update. `/admins/{userId}` denies all client writes.
5. **Path Variable & Denial-of-Wallet Invariant**: Every single-document operation (`get`, `create`, `update`, `delete`) validates `isValidId(id)` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars), and every string and array field enforces strict `.size()` bounds.
6. **Temporal Integrity**: `createdAt == request.time` is enforced on create; `updatedAt == request.time` is enforced on both create and update.
7. **Anti-Update-Gap & Shadow Field Guard**: Every collection uses a dedicated `isValid<Entity>(incoming())` helper enforcing `keys().hasAll(...) && keys().hasOnly(...)`, called on both `create` and `update`, with explicit `affectedKeys().hasOnly(...)` action branches on `update`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)

1. **Shadow Field Injection on Customer Sync (`synced_customers/c1`)**:
   ```json
   { "memberId": "320224", "name": "Test", "mobile": "01700", "billStatus": "Active", "mac": "AA:BB:CC:DD:EE:FF", "ponPort": "PON1", "lengthMeter": 120, "rxPower": "-19.5", "txPower": "2.1", "status": "Online", "losReason": "None", "lastSynced": "2026-11-19T00:00:00Z", "ownerUid": "uid_attacker", "isAdminOverride": true }
   ```
2. **Owner UID Spoofing (`warm_reboot_schedules/s1`)**:
   ```json
   { "ponPort": "PON1", "windowTime": "03:00", "recurrence": "daily", "weekdays": [0,1], "onlyIfStuckSessions": true, "enabled": true, "ownerUid": "uid_victim", "createdAt": "<SERVER_TIME>", "updatedAt": "<SERVER_TIME>" }
   ```
3. **Self-Assigned Admin Role (`users/uid_attacker`)**:
   ```json
   { "uid": "uid_attacker", "email": "attacker@example.com", "displayName": "Attacker", "role": "admin", "createdAt": "<SERVER_TIME>", "updatedAt": "<SERVER_TIME>" }
   ```
4. **Privilege Escalation Update (`users/uid_attacker` role change)**:
   ```json
   { "role": "admin", "updatedAt": "<SERVER_TIME>" }
   ```
5. **Client-Forged Timestamp (`fiber_health_alerts/a1`)**:
   ```json
   { "onuId": "onu-1", "onuName": "X", "onuMac": "AA:BB:CC:DD:EE:01", "ponPort": "PON1", "previousRxDbm": -19, "currentRxDbm": -25, "dropDbm": 6, "distanceMeters": 300, "severity": "critical", "acknowledged": false, "ownerUid": "uid_attacker", "createdAt": "1999-01-01T00:00:00Z", "updatedAt": "<SERVER_TIME>" }
   ```
6. **ID Poisoning / Path Traversal Payload (`synced_customers/bad$id..1500chars`)**:
   Document ID containing `..`, `$`, whitespace, or >128 characters.
7. **Unverified Email Write (`synced_customers/c2` with `email_verified: false`)**:
   Valid payload submitted with an auth token whose `email_verified` claim is `false`.
8. **Cross-Tenant PII List Query (`synced_customers` list without `ownerUid` match)**:
   Authenticated non-admin issuing `collection('synced_customers').get()` without `.where('ownerUid', '==', uid)`.
9. **Cross-Tenant Single-Doc PII Read (`users/uid_victim` or `synced_customers/victim_doc`)**:
   Non-owner authenticated user attempting `get` on another operator's document.
10. **Unbounded Array / Payload Exhaustion (`warm_reboot_schedules/s2` with 20 weekday items)**:
    ```json
    { "ponPort": "PON2", "windowTime": "03:30", "recurrence": "custom", "weekdays": [0,1,2,3,4,5,6,7,8,9,10], "onlyIfStuckSessions": true, "enabled": true, "ownerUid": "uid_attacker", "createdAt": "<SERVER_TIME>", "updatedAt": "<SERVER_TIME>" }
    ```
11. **Terminal State / Immutable Field Mutation (`fiber_health_alerts/a1`)**:
    Attempting to flip `acknowledged: true` back to `false` by a non-admin, or altering `ownerUid` / `createdAt`.
12. **Type Poisoning on Speed Test Update (`speed_test_results/r1`)**:
    ```json
    { "pingMs": "malicious-string-instead-of-number", "updatedAt": "<SERVER_TIME>" }
    ```
13. **Cross-Tenant Field Staff & Work Order Write (`field_work_orders/wo1`)**:
    Creating or updating a `field_work_orders` or `field_staff_members` document with `ownerUid != request.auth.uid` or invalid `status` enum / shadow field injection must return `PERMISSION_DENIED`.

