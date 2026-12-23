import { Router } from 'express';
import path from 'node:path';
import { requireAuth } from '../middleware/auth';
import type { RoleCode } from '../../src/shared/types';

const guides: { id: string; title: string; roles: RoleCode[] }[] = [
  { id: 'accueil', title: 'Accueil et rendez-vous', roles: ['ACCUEIL'] },
  { id: 'consultation', title: 'De la consultation au suivi', roles: ['MEDECIN'] },
  { id: 'coordination', title: 'Suivis et tâches internes', roles: ['MEDECIN', 'ACCUEIL'] },
  { id: 'dossier', title: 'Dossiers patients et documents', roles: ['MEDECIN'] },
  { id: 'caisse', title: 'Prestations et paiements', roles: ['ACCUEIL'] },
  { id: 'administration', title: 'Administration du cabinet', roles: ['ADMIN'] },
  { id: 'codes', title: 'Créer un compte et remettre son code de connexion', roles: ['ADMIN'] },
  { id: 'patient', title: 'Mon espace patient', roles: ['PATIENT'] },
];

function canView(userRoles: RoleCode[], guideRoles: RoleCode[]): boolean {
  return userRoles.includes('ADMIN') || guideRoles.some((role) => userRoles.includes(role));
}

export const guideRouter = Router();
guideRouter.use(requireAuth, (_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});

guideRouter.get('/', (req, res) => {
  const visible = guides.filter(({ roles }) => canView(req.user!.roles, roles));
  res.json(visible.map(({ id, title }) => ({ id, title })));
});

guideRouter.get('/:asset', (req, res, next) => {
  const [id, extension, extra] = req.params.asset.split('.');
  const guide = guides.find((item) => item.id === id);
  if (!guide || extra !== undefined || (extension !== 'mp4' && extension !== 'vtt')) {
    return res.status(404).json({ error: 'Guide introuvable.' });
  }
  if (!canView(req.user!.roles, guide.roles)) {
    return res.status(403).json({ error: 'Accès à ce guide refusé.' });
  }
  if (extension === 'vtt') res.type('text/vtt; charset=utf-8');
  res.sendFile(path.resolve('guide-media', `${guide.id}.${extension}`), (error) => {
    if (error) next(error);
  });
});
