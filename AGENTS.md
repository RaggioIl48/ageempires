# Rules for every agent working on Classroom Empires

These rules are mandatory for every agent and every delivery (art, interface, sound, combat, network).

## One official version

- The game that classes use is the branch `integration/classroom-empires-upgrade`, installed at `C:\Users\Usuario Admin\.codex\worktrees\classroom-empires-upgrade\Age of empires`. Keep `main` unchanged and require current explicit authorization for any push. Do not create additional game installations or publish experimental builds as official.
- Work in your own branch and worktree. Your delivery is not finished while it lives only there: it must be merged into the official branch, pass the Online release contract and be served by the official installation (or be explicitly handed off as pending, with the reason).
- Never use `git reset --hard`, force-push or destructive clean-up. Never delete other agents' branches, worktrees or local changes.

## Online release contract (mandatory)

Read [docs/ONLINE_RELEASE_CONTRACT.md](docs/ONLINE_RELEASE_CONTRACT.md) before integrating or promoting anything.

- Before integrating: verify the real base and final SHA; `npm run release:check` lists the Online files your change touches. Touching the launcher, `server/src/net/`, `server/src/lobby/`, `shared/protocol.ts`, `client/src/net.ts` or `vite.config.ts` from an art/UI/sound/combat task needs a stated reason.
- Before promoting: `npm run typecheck`, `npm test`, `npm run test:launcher` and `npm run release:check` must pass. After the official installation serves the new revision: `npm run release:check -- --promote --public <origin>`.
- After each approved and validated integration, synchronize `integration/classroom-empires-upgrade` with the identically named branch on the original `origin` only when publication authorization is current. Verify the canonical repository, remote, branch, approved HEAD, write permissions and divergence before a normal push. Never force-push. Verify that the live remote SHA exactly matches the approved local commit and record the outcome in the delivery report. See [GitHub synchronization](docs/ONLINE_RELEASE_CONTRACT.md#github-synchronization).
- Verify independently that the official server on port `8080` serves the approved revision. Keep the installation and active matches running until the promotion conditions are met.
- Never simulate a public or external-network test. Report what was not verified.
- Never write tunnel tokens, connector credentials or the teacher PIN to Git, Engram, logs or reports.

## Gameplay invariants

- The server is authoritative; art changes never change unit stats, range, damage or balance.
- Fog of war, room isolation, the teacher PIN, session tokens and replaced-connection revocation must keep working (covered by `npm test`).
