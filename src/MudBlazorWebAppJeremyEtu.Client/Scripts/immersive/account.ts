// Compte Immersive : appel d'authentification, persistance de session et règles d'achat des couleurs.
// Le jeu décide de la présence et de l'affichage ; ce module ne fait que le réseau et les règles.

import { API_BASE } from './config.ts';
import { reportIgnoredError } from './util.ts';

export async function requestAuth(mode: string, userName: string, password: string) {
    const response = await fetch(`${API_BASE}/auth/${mode}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userName, password }),
    });
    return response.ok ? response.json() : null;
}

export function authFailureMessage(mode: string) {
    return mode === 'login' ? 'Connexion refusée' : 'Inscription impossible';
}

export function authSuccessMessage(mode: string, displayName: string) {
    return `${mode === 'login' ? 'Connecté' : 'Compte créé'}: ${displayName}`;
}

export function persistAccount(storage: Pick<Storage, 'setItem'>, token: string, profile: unknown) {
    try {
        storage.setItem('immersive-token', token);
        storage.setItem('immersive-profile', JSON.stringify(profile));
    } catch (error) {
        reportIgnoredError('session.save', error);
    }
}

export function persistLocalProfile(storage: Pick<Storage, 'setItem' | 'removeItem'>, profile: unknown) {
    try {
        storage.removeItem('immersive-token');
        storage.setItem('immersive-profile', JSON.stringify(profile));
    } catch (error) {
        reportIgnoredError('session.clear', error);
    }
}

export function colorPurchaseStatus(item: { color: string; price: number }, ownedColors: Set<string>, balance: number) {
    if (ownedColors.has(item.color)) {
        return 'owned';
    }
    return balance >= item.price ? 'affordable' : 'insufficient';
}
