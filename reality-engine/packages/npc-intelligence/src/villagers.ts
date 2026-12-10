import { Random, type Seed } from '@reality/engine-core';
import type { NpcProfile } from './brain.js';
import type { VillageNav } from './villageNav.js';

/**
 * The five villagers of the test world with their daily routines. Homes are
 * picked from the village's houses (deterministic for the seed); the smith
 * works in front of his house, the innkeeper's house is the inn.
 */
export function defaultVillagers(nav: VillageNav, seed: Seed): NpcProfile[] {
  if (nav.homes.length < 5) throw new RangeError('The village needs at least five houses for its villagers');
  const rng = new Random(`${String(seed)}:villagers`);
  const free = nav.homes.map((_, i) => i);
  const take = (): number => free.splice(rng.int(0, free.length), 1)[0]!;
  const [baker, smith, farmer, innkeeper, trader] = [take(), take(), take(), take(), take()];
  const home = (i: number): string => `home:${i}`;
  const front = (i: number): string => `front:${i}`;
  return [
    {
      id: 'greta',
      name: 'Greta',
      role: 'Bäckerin',
      dnaSeed: 'npc:greta',
      schedule: [
        { from: 0, place: home(baker), activity: 'schläft' },
        { from: 5, place: home(baker), activity: 'backt Brot' },
        { from: 7, place: 'market', activity: 'verkauft Brot' },
        { from: 12, place: home(baker), activity: 'isst zu Mittag' },
        { from: 13, place: 'market', activity: 'verkauft Brot' },
        { from: 17, place: 'well', activity: 'holt Wasser und plaudert' },
        { from: 19, place: front(baker), activity: 'sitzt vor dem Haus' },
        { from: 21, place: home(baker), activity: 'schläft' },
      ],
    },
    {
      id: 'bruno',
      name: 'Bruno',
      role: 'Schmied',
      dnaSeed: 'npc:bruno',
      schedule: [
        { from: 0, place: home(smith), activity: 'schläft' },
        { from: 7, place: front(smith), activity: 'schmiedet' },
        { from: 12, place: front(innkeeper), activity: 'isst beim Wirtshaus' },
        { from: 13, place: front(smith), activity: 'schmiedet' },
        { from: 18, place: home(innkeeper), activity: 'sitzt im Wirtshaus' },
        { from: 21.5, place: home(smith), activity: 'schläft' },
      ],
    },
    {
      id: 'lotte',
      name: 'Lotte',
      role: 'Bäuerin',
      dnaSeed: 'npc:lotte',
      schedule: [
        { from: 0, place: home(farmer), activity: 'schläft' },
        { from: 5, place: 'end:east', activity: 'arbeitet auf dem Feld' },
        { from: 11, place: 'well', activity: 'holt Wasser' },
        { from: 12, place: home(farmer), activity: 'isst zu Mittag' },
        { from: 13, place: 'end:east', activity: 'arbeitet auf dem Feld' },
        { from: 18, place: 'plaza', activity: 'unterhält sich' },
        { from: 20, place: home(farmer), activity: 'schläft' },
      ],
    },
    {
      id: 'anton',
      name: 'Anton',
      role: 'Wirt',
      dnaSeed: 'npc:anton',
      schedule: [
        { from: 0, place: home(innkeeper), activity: 'schläft' },
        { from: 8, place: 'market', activity: 'kauft ein' },
        { from: 9.5, place: front(innkeeper), activity: 'bewirtet Gäste' },
        { from: 15, place: 'well', activity: 'holt Wasser' },
        { from: 16, place: front(innkeeper), activity: 'bewirtet Gäste' },
        { from: 23, place: home(innkeeper), activity: 'schläft' },
      ],
    },
    {
      id: 'mia',
      name: 'Mia',
      role: 'Händlerin',
      dnaSeed: 'npc:mia',
      schedule: [
        { from: 0, place: home(trader), activity: 'schläft' },
        { from: 7, place: 'end:south', activity: 'begrüßt Reisende' },
        { from: 9, place: 'market', activity: 'verkauft Stoffe' },
        { from: 12, place: 'well', activity: 'macht Mittagspause' },
        { from: 13, place: 'end:west', activity: 'sammelt Kräuter' },
        { from: 16, place: 'plaza', activity: 'erzählt Neuigkeiten' },
        { from: 19.5, place: home(innkeeper), activity: 'sitzt im Wirtshaus' },
        { from: 22, place: home(trader), activity: 'schläft' },
      ],
    },
  ];
}
