import type { PairingRoute, PairingRouteRequest } from '../contract-pairing-route.js';
import { badRequest, json, notFound } from './http.js';
import { get, post, postJson, type Route } from './router.js';

// A Record so adding a route to the contract union fails to compile until it is listed here.
const ROUTES: Record<PairingRoute, true> = {
  none: true,
  downgrade: true,
  wsl: true,
  device: true,
  container: true,
  orbstack: true,
};

function isPairingRoute(v: unknown): v is PairingRoute {
  return typeof v === 'string' && Object.hasOwn(ROUTES, v);
}

/** `raw` absent means dock 0. Dock 0 is always valid (the default, even before a deck is plugged
 *  in); any other index must be a running dock or one with a saved route. */
function dockOf(raw: unknown, known: { dock: number }[]): number | null {
  const dock = raw ?? 0;
  if (typeof dock !== 'number' || !Number.isInteger(dock)) return null;
  return dock === 0 || known.some((d) => d.dock === dock) ? dock : null;
}

export const pairingRouteRoutes: Route[] = [
  get('/api/pairing-route', ({ pairingRoute }) => json(pairingRoute.status())),
  postJson<Partial<PairingRouteRequest>>('/api/pairing-route', async (body, { pairingRoute }) => {
    if (!isPairingRoute(body.route)) return badRequest('route must be a known pairing route');
    const dock = dockOf(body.dock, pairingRoute.status().docks);
    if (dock === null) return badRequest('dock must be a known dock index');
    return json(await pairingRoute.setRoute(body.route, dock));
  }),
  post('/api/pairing-route/dismiss', ({ pairingRoute }) => json(pairingRoute.dismiss())),
  get('/api/pairing-route/command', async ({ pairingRoute, url }) => {
    const kind = url.searchParams.get('kind');
    if (kind !== 'curl' && kind !== 'wget' && kind !== 'node' && kind !== 'container') {
      return badRequest('kind must be curl, wget, node or container');
    }
    const rawDock = url.searchParams.get('dock');
    const dock = dockOf(
      rawDock === null ? undefined : Number(rawDock),
      pairingRoute.status().docks,
    );
    if (dock === null) return badRequest('dock must be a known dock index');
    const command = await pairingRoute.command(kind, dock);
    // No script route selected, or no LAN address: nothing to run.
    return command === null ? notFound() : json({ command });
  }),
  get('/api/pairing-route/probe', async ({ pairingRoute, url }) =>
    json(await pairingRoute.probe(url.searchParams.has('fresh'))),
  ),
];
