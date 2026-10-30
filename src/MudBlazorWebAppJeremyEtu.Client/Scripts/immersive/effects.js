// @ts-check
// Particules Immersive : impulsions, éclats de chute et célébration d'arrivée.
// La fabrique reçoit la scène et les réglages vivants ; le jeu décide quand émettre.

import * as THREE from 'three';
import { disposeMesh } from './meshes.js';

/**
 * @typedef {{ mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, life: number, maxLife: number, velocity?: THREE.Vector3 }} Particle
 */

/** @param {string} quality */
function particleLimit(quality) {
    return quality === 'high' ? 180 : quality === 'performance' ? 45 : 100;
}

/**
 * @param {THREE.Scene} scene
 * @param {{ reducedEffects?: boolean, quality: string }} settings
 */
export function createParticles(scene, settings) {
    /** @type {Particle[]} */
    const particles = [];

    /**
     * @param {Particle['mesh']} mesh
     * @param {Omit<Particle, 'mesh'>} particle
     */
    function add(mesh, particle) {
        scene.add(mesh);
        particles.push({ mesh, ...particle });
    }

    return {
        /**
         * @param {THREE.Vector3} position
         * @param {THREE.ColorRepresentation} color
         */
        pulse(position, color) {
            if (settings.reducedEffects || particles.length >= particleLimit(settings.quality)) {
                return;
            }
            const geometry = new THREE.RingGeometry(0.5, 0.62, 32);
            const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.copy(position);
            add(mesh, { life: 0.45, maxLife: 0.45 });
        },
        /**
         * @param {THREE.Vector3} position
         * @param {THREE.ColorRepresentation} color
         */
        burst(position, color) {
            if (settings.reducedEffects) {
                return;
            }
            const count = settings.quality === 'high' ? 16 : settings.quality === 'performance' ? 6 : 10;
            for (let index = 0; index < count; index += 1) {
                const geometry = new THREE.BoxGeometry(0.18, 0.18, 0.18);
                const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
                const mesh = new THREE.Mesh(geometry, material);
                mesh.position.copy(position);
                const direction = new THREE.Vector3(THREE.MathUtils.randFloatSpread(5), THREE.MathUtils.randFloatSpread(5), 0);
                add(mesh, { life: 0.8, maxLife: 0.8, velocity: direction });
            }
        },
        /** @param {number} levelLength */
        celebration(levelLength) {
            const basePosition = new THREE.Vector3(levelLength + 1.1, 2.7, 0);
            const colors = ['#22d3ee', '#facc15', '#fb7185', '#a3e635', '#c084fc', '#ffffff'];
            const count = settings.reducedEffects ? 10 : settings.quality === 'high' ? 44 : settings.quality === 'performance' ? 16 : 30;
            for (let index = 0; index < count; index += 1) {
                const geometry = new THREE.BoxGeometry(0.16, 0.16, 0.16);
                const material = new THREE.MeshBasicMaterial({ color: colors[index % colors.length], transparent: true, opacity: 0.95 });
                const mesh = new THREE.Mesh(geometry, material);
                mesh.position.copy(basePosition);
                const angle = (index / count) * Math.PI * 2;
                const speed = THREE.MathUtils.randFloat(2.5, 6.5);
                const direction = new THREE.Vector3(Math.cos(angle) * speed, Math.sin(angle) * speed + 1.2, 0);
                add(mesh, { life: 1.3, maxLife: 1.3, velocity: direction });
            }
        },
        /** @param {number} delta */
        update(delta) {
            for (let index = particles.length - 1; index >= 0; index -= 1) {
                const particle = particles[index];
                particle.life -= delta;
                particle.mesh.material.opacity = Math.max(particle.life / particle.maxLife, 0);
                particle.mesh.scale.addScalar(delta * 2.5);
                if (particle.velocity) {
                    particle.mesh.position.addScaledVector(particle.velocity, delta);
                }
                if (particle.life <= 0) {
                    scene.remove(particle.mesh);
                    disposeMesh(particle.mesh);
                    particles.splice(index, 1);
                }
            }
        },
        clear() {
            for (const particle of particles) {
                disposeMesh(particle.mesh);
            }
            particles.length = 0;
        }
    };
}
