import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'authz:public';
export const IS_AUTHENTICATED = 'authz:authenticated';

/** No session required (register, login, logout, health). Mutating public routes still need the CSRF header. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Session required, no project (routes 4-6). The marker lets the route-discovery test see every route is classified. */
export const Authenticated = () => SetMetadata(IS_AUTHENTICATED, true);
