/**
 * Client bundle config, following the repo pattern (packages/client/
 * ui-settings-agent-loop/tsdown.config.ts).
 *
 * The `clientBundle` preset lives in the harness repo at
 * packages/client/tsdown.client.ts and is not published, so this import
 * resolves only when the package is vendored into the repo tree (or when
 * the preset is reproduced for a standalone build, as
 * docs/cookbook/adding-a-settings-card.md §5 describes). Until then the
 * client face is typechecked with `npm run typecheck:client` but not
 * bundled — see DESIGN.md §7.
 */
import { clientBundle } from '../tsdown.client.ts'

export default clientBundle(import.meta.dirname, ['lib/types/index.js'])
