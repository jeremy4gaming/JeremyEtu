// Types shared by the world/ modules and re-exported by world.ts.
import type { TrackRoute } from '../../run-mode.ts';
import type { Object3D, Group, Mesh, InstancedMesh, Material, BufferGeometry, Color } from 'three/webgpu';
import type { Rail, Thermal } from '../../features.ts';
import type { createChunkInstancePool } from '../../scenery.ts';

export type MeshLike = Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };
export type KeeperSource = {
    isMesh?: boolean;
    isInstancedMesh?: boolean;
    geometry?: BufferGeometry;
    material?: Material | Material[];
    receiveShadow?: boolean;
    castShadow: boolean;
};
export type MatrixArray = { [index: number]: number };
export type RailColors = { body: Color; post: Color; edge: Color };
export interface FeatureMeshes {
    rails: InstancedMesh;
    thermals: InstancedMesh;
    hazards: InstancedMesh;
    colors: RailColors;
    levelColors: Map<string, RailColors>;
    dust: Color;
    railList: Rail[];
    thermalList: Thermal[];
}
export type ChunkInstances = {
    pebbles: ReturnType<typeof createChunkInstancePool>;
    piers: ReturnType<typeof createChunkInstancePool> | null;
    first: number;
    last: number;
    dirty: boolean;
};
export type PipelineWarmup = { keepers?: Group | null; keeperMeshes?: Mesh[] };
export type ChunkPickup = {
    mesh: Object3D;
    x: number;
    y: number;
    id: string;
    route: TrackRoute | null;
    points: number;
};
export type AddPickup = (x: number, y: number, id: string, route: TrackRoute | null, points?: number) => void;
