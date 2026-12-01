export type OperationControlAccess = {
  viewAs: unknown | null;
  isPlatformAdmin: boolean;
  hasPermission: (permission: string, eventId?: string) => boolean;
};

const privateRoutes = ['/excon', '/excon/intelligence', '/excon/availability', '/scenario', '/scenario/control', '/scenario-data', '/broadcast'] as const;

// Presentation and participant workspaces intentionally remain independent.
export function operationControlEvent(pathname: string): string | null {
  const match = /^\/events\/([^/]+)(\/.*)$/.exec(pathname);
  if (match && (privateRoutes.some(route => route === match[2]) || match[2] === '/evaluation/after-action')) return match[1]!;
  return /^\/admin\/events\/([^/]+)\/(?:data|report)$/.exec(pathname)?.[1] ?? null;
}

export function canOpenOperationControl(eventId: string, access: OperationControlAccess): boolean {
  return !access.viewAs && access.hasPermission('scenario.manage', eventId);
}

export function operationControlLinks(eventId: string, access: OperationControlAccess) {
  if (!canOpenOperationControl(eventId, access)) return [];
  const root = '/events/' + eventId;
  const links = [
    {href: root+'/excon', label: 'control.overview'},
    ...(access.hasPermission('scenario.read',eventId) ? [{href:root+'/scenario/control',label:'workspace.excon.runSheet'}] : []),
    {href:root+'/scenario-data',label:'admin.dashboard.dataPreparation'},
    {href:root+'/broadcast',label:'workspace.excon.broadcast'},
    {href:root+'/excon/intelligence',label:'workspace.excon.intelligence'},
    ...(access.hasPermission('evaluation.read',eventId) ? [{href:root+'/evaluation/after-action',label:'workspace.excon.review'}] : []),
    ...(access.isPlatformAdmin ? [
      {href:root+'/excon/availability',label:'control.availability'},
      {href:'/admin/events/'+eventId+'/data',label:'admin.dashboard.retention'},
      {href:'/admin/events/'+eventId+'/report',label:'control.report'},
    ] : []),
  ];
  return links;
}

export function isPrivateControlShortcut(href: string, eventId: string): boolean {
  const path = href.split('?')[0];
  return privateRoutes.some(route => path === '/events/'+eventId+route);
}
