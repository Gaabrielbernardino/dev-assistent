import { Global, Module } from '@nestjs/common';
import { ProviderConfigStore } from '../agent/backends/provider-config.store.js';
import { BuildStore } from '../build/build.store.js';
import { MethodologyStore } from '../build/methodology-store.js';
import { OrdersStore } from '../orders/orders.store.js';
import { ProjectsStore } from '../projects/projects.store.js';
import { SessionStore } from '../session/session.store.js';
import { SettingsStore } from '../settings/settings.store.js';
import { WorkSessionsStore } from '../work-sessions/work-sessions.store.js';
import { JsonFileStoreFactory } from './json-file.store.js';

const STORAGE_PROVIDERS = [
  JsonFileStoreFactory,
  BuildStore,
  MethodologyStore,
  OrdersStore,
  ProjectsStore,
  SessionStore,
  SettingsStore,
  WorkSessionsStore,
  ProviderConfigStore,
];

@Global()
@Module({
  providers: STORAGE_PROVIDERS,
  exports: STORAGE_PROVIDERS,
})
export class StorageModule {}
