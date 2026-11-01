import type { Voice } from './types.ts';
import { required } from '../../shared/required.ts';

// A voice is a set of scheduled sources and nodes, released together when it ends.
export function voiceBuilder() {
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const stops: Map<AudioScheduledSourceNode, number> = new Map();
    const stopOf = (source: AudioScheduledSourceNode) => stops.get(source) ?? 0;
    return {
        add<T extends AudioNode>(node: T): T {
            nodes.push(node);
            return node;
        },
        source<T extends AudioScheduledSourceNode>(node: T, when: number, stop: number): T {
            node.start(when);
            node.stop(stop);
            sources.push(node);
            nodes.push(node);
            stops.set(node, stop);
            return node;
        },
        finish(out: GainNode): Voice {
            nodes.push(out);
            const anchor = sources.reduce(
                (best, source) => (stopOf(source) > stopOf(best) ? source : best),
                required(sources[0], 'sources[0]')
            );
            return { sources, nodes, out, anchor, end: stopOf(anchor) };
        },
    };
}
