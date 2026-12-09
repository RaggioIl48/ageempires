# Online release contract

Every change to Classroom Empires — art, interface, sound, combat or network — reaches the official installation only through this contract. Its verifiable parts are executable: `npm test` (Vitest, including `server/test/release-check.test.ts`) and `npm run release:check`.

## One official version

| Item | Value |
| --- | --- |
| Official branch | `integration/classroom-empires-upgrade` (not `main`, which is behind and is never merged without explicit approval) |
| Official installation | `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires`, a worktree of the canonical repository |
| Canonical remote | `origin` → `https://github.com/RaggioIl48/ageempires.git` (push only with explicit approval; never force-push) |
| Internal port | `127.0.0.1:8080`, used by Node.js and the Cloudflare connector only. It is not a student entry point. |
| Desktop entry | `Desktop\Classroom Empires.bat`, which enters the official installation (`pushd`) and runs its launcher. The launcher builds the checked-out revision, stamps it and refuses a port held by another revision. The previous `(aula)`/`(online)` shortcuts are archived in a backup folder on the desktop. `Crear icono en el escritorio.bat` in the installation can add an iconed shortcut to its own `Classroom Empires.bat`. |

Agents may work in their own branches and worktrees. An approved delivery is finished only when it is merged into the official branch, verified with this contract, and the official installation serves its revision. A worktree that is no longer needed is removed with `git worktree remove` after its branch is merged; branches and tags stay for recovery.

## A. Before integrating

1. Verify the base: `git merge-base --is-ancestor <official HEAD> <candidate>` and record the candidate's real final SHA (`git rev-parse`), not the one reported in a handoff.
2. List the Online surface the candidate changes: `npm run release:check` prints it (launcher, `server/src/net/`, `server/src/lobby/`, `shared/protocol.ts`, `client/src/net.ts`, `vite.config.ts`, packaging and launchers).
3. A change to `shared/protocol.ts` is a protocol change: client and server are promoted together and the change is written in the merge commit.
4. An art, sound, UI or combat delivery that touches the Online surface without saying why is returned to its author.

## B. While integrating

- Merge with `--no-ff` so each delivery stays visible and revertible; resolve JSON manifests key by key, never by taking a whole file from one side.
- Keep tunnel settings (`CE_TUNNEL_ORIGIN`, `CE_TUNNEL_TOKEN_FILE`) out of Git and out of art, gameplay and UI code. Tokens, PINs and connector credentials are never written to the repository, Engram, logs or reports.
- Do not copy built files between checkouts. The launcher builds into a fresh private directory at every start and serves only that directory.
- Run `npm run typecheck`, `npm test` and `npm run test:launcher`.

## C. Before promoting

Run, from the integration worktree, with a clean tree:

```powershell
npm run release:check
```

It builds the revision, serves it on an isolated loopback port (never 8080, never a tunnel) and checks:

| Check | How |
| --- | --- |
| Built revision | the page carries `classroom-empires-build` = HEAD and the server sends `X-Classroom-Empires-Build` |
| HTTP | the student page refers to the exact built JavaScript bundle, byte for byte |
| WebSocket | the game answers a ping on `/ws` |
| PIN | a teacher behind a proxy is refused without the PIN and admitted with it |
| Room | a wrong room code is refused; two students join (Vikings, Mongols); the match starts |
| Reconnection | a student drops and returns with the session token to the same seat |
| Room close | the teacher closes the room and it disappears from the server |
| Stale release | the launcher's guard refuses a server that reports another revision |
| Launcher suite | `scripts/desktop-online.test.mjs` (not part of `npm test`) |
| Desktop entry | the desktop shortcut resolves to this repository on the official branch |

Then, after the official installation runs the new revision, prove the public path:

```powershell
npm run release:check -- --promote --public https://<current public origin>
```

`--promote` turns a missing public origin or a desktop entry that points elsewhere into a failure. `--public` repeats the revision, bundle and WSS checks through Cloudflare and gets a game reply over WSS. A check from this same computer proves the Cloudflare edge route, not an independent network: a test from another network and another physical device is recorded separately, and only when it really happened.

## Promotion

1. No active class: the teacher panel shows no running room, or the teacher confirms the window can close.
2. Recovery reference: `git tag official-pre-<name> <current official HEAD>`.
3. In the official worktree: `git merge --ff-only <integration branch>`. If it is not a fast-forward, stop: integrate again on top of the official branch. Never `reset --hard`, never force.
4. Close the running launcher window (Enter), open **Classroom Empires** from the desktop, and confirm the console prints the new revision and the browser page carries the same `classroom-empires-build`.
5. Run `npm run release:check -- --promote --public <origin>` from the official worktree.

## Rollback

The official worktree returns to the previous verified revision without losing history:

```powershell
git -C "C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires" switch --detach official-pre-<name>
```

Close and reopen the launcher; it builds and stamps that revision. To return to the official branch afterwards: `git switch integration/classroom-empires-upgrade`. Live matches are kept in memory: restarting the game server ends them, and no rollback restores them.

## Tunnel modes and their limits

- **Named tunnel (permanent):** requires an authorized Cloudflare account, a domain on that account and a connector token stored outside the checkout. Set `CE_TUNNEL_ORIGIN` and `CE_TUNNEL_TOKEN_FILE` for the launcher. The hostname is stable, so students keep their browser session across connector restarts. Only one owner may run the connector: the launcher, or a Windows service — never both. See [JUGAR_ONLINE.md](JUGAR_ONLINE.md).
- **Quick Tunnel (temporary):** no account. The hostname changes every time a new tunnel opens; a new hostname cannot read the old one's browser storage, so students must open the new link and rejoin. It is a fallback, not a permanent solution.
