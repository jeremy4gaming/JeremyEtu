// Types partagés par le HUD en partie (runtime/Hud.ts et runtime/hud/*). Types seulement.
import type { CHAPTERS } from '../../meta/Catalog.ts';
import type { CameraFrame } from '../Camera.ts';
import type { Hud, HudRenderModel } from '../HudView.ts';

export type Chapter = (typeof CHAPTERS)[number];
export type VoyageWhere = { chapter: Chapter | null; progress: number };
export type HudModelData = { -readonly [K in keyof HudRenderModel]: HudRenderModel[K] } & {
    mastery: number;
    flowOn: boolean;
    flowGauge: number;
    flowActive: boolean;
    flowLevel: number;
    stormOn: boolean;
    stormGap: number;
    stormDanger: number;
    stormWarn: number;
    trick: string | null | undefined;
    trickKey: number | undefined;
};
export type HudState = Hud & { model?: HudModelData; voyage?: VoyageWhere };
export type HudFrame = CameraFrame | null;
export type HudRunStats = {
    bestTrick?: { name: string; points: number } | null;
    endReason?: string | null;
    tricks?: number;
    maxMultiplier?: number;
    closeCalls?: number;
    hazardClears?: number;
    perfects?: number;
    flows?: number;
};
export type HudStorySave = { chapters?: Record<string, { memories?: readonly boolean[] } | undefined> };
