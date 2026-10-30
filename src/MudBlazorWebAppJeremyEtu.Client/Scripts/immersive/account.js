// @ts-check
// Compte Immersive : appel d'authentification, persistance de session et règles d'achat des couleurs.
// Le jeu décide de la présence et de l'affichage ; ce module ne fait que le réseau et les règles.

import { API_BASE } from './config.js';
import { reportIgnoredError } from './util.js';

/**
 * @param {string} mode
 * @param {string} userName
 * @param {string} password
 */
export async function requestAuth(mode, userName, password) {
    const response = await fetch(`${API_BASE}/auth/${mode}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ userName, password })
    });
    return response.ok ? response.json() : null;
}

/** @param {string} mode */
export function authFailureMessage(mode) {
    return mode === 'login' ? 'Connexion refusée' : 'Inscription impossible';
}

/**
 * @param {string} mode
 * @param {string} displayName
 */
export function authSuccessMessage(mode, displayName) {
    return `${mode === 'login' ? 'Connecté' : 'Compte créé'}: ${displayName}`;
}

/**
 * @param {Pick<Storage, 'setItem'>} storage
 * @param {string} token
 * @param {unknown} profile
 */
export function persistAccount(storage, token, profile) {
    try {
        storage.setItem('immersive-token', token);
        storage.setItem('immersive-profile', JSON.stringify(profile));
    } catch (error) {
        reportIgnoredError('session.save', error);
    }
}

/**
 * @param {Pick<Storage, 'setItem' | 'removeItem'>} storage
 * @param {unknown} profile
 */
export function persistLocalProfile(storage, profile) {
    try {
        storage.removeItem('immersive-token');
        storage.setItem('immersive-profile', JSON.stringify(profile));
    } catch (error) {
        reportIgnoredError('session.clear', error);
    }
}

/**
 * @param {{ color: string, price: number }} item
 * @param {Set<string>} ownedColors
 * @param {number} balance
 */
export function colorPurchaseStatus(item, ownedColors, balance) {
    if (ownedColors.has(item.color)) {
        return 'owned';
    }
    return balance >= item.price ? 'affordable' : 'insufficient';
}
