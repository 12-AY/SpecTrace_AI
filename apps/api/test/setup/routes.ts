import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { ModulesContainer } from '@nestjs/core';
import { AUTHORIZE, type AuthorizeMetadata } from '../../src/authz/decorators/authorize';
import { IS_AUTHENTICATED, IS_PUBLIC } from '../../src/authz/decorators/markers';

export type Marker = 'public' | 'authenticated' | 'authorize';

export interface RouteInfo {
  method: string;
  path: string;
  controller: string;
  handler: string;
  markers: Marker[];
  authorize?: AuthorizeMetadata;
}

const join = (...parts: string[]) => '/' + parts.map((p) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/');

/** Every HTTP route the application registers, with the authorization markers found on it. */
export function listRoutes(app: INestApplication): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as (new (...a: never[]) => object) | null;
      if (!controller) continue;
      const base = (Reflect.getMetadata(PATH_METADATA, controller) as string | undefined) ?? '';
      for (const name of Object.getOwnPropertyNames(controller.prototype)) {
        const handler = (controller.prototype as Record<string, unknown>)[name];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (method === undefined) continue;
        const sub = (Reflect.getMetadata(PATH_METADATA, handler) as string | undefined) ?? '';
        const read = <T>(key: string): T | undefined => Reflect.getMetadata(key, handler) ?? Reflect.getMetadata(key, controller);
        const markers: Marker[] = [];
        if (read<boolean>(IS_PUBLIC)) markers.push('public');
        if (read<boolean>(IS_AUTHENTICATED)) markers.push('authenticated');
        const authorize = read<AuthorizeMetadata>(AUTHORIZE);
        if (authorize) markers.push('authorize');
        routes.push({ method: RequestMethod[method], path: join('api', base, sub), controller: controller.name, handler: name, markers, authorize });
      }
    }
  }
  return routes.sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));
}
