import { diagnoseLangfuse } from './infrastructure/langfuse-diagnostic';
import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { DatabaseConnection } from '../../db/database-connection';
import { DatabaseModule } from '../../db/database.module';
import { SettingsProbeService } from './application/settings-probe-service';
import { SettingsService } from './application/settings-service';
import { safeProviderFetch } from '../../platform/http/safe-provider-fetch';
import { CredentialCipher } from './infrastructure/credential-cipher';
import { PostgresSettingsStore } from './infrastructure/postgres-settings-store';
import { SettingsController } from './interfaces/http/settings.controller';
import { PreferencesController } from './interfaces/http/preferences.controller';
import { PreferencesService } from './application/preferences-service';
import { PostgresPreferencesStore } from './infrastructure/postgres-preferences-store';
@Module({
  imports: [DatabaseModule, IdentityModule],
  controllers: [SettingsController, PreferencesController],
  providers: [
    {
      provide: PreferencesService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new PreferencesService(new PostgresPreferencesStore(connection.db)),
    },
    {
      provide: SettingsProbeService,
      inject: [SettingsService],
      useFactory: (settings: SettingsService) =>
        new SettingsProbeService(settings, safeProviderFetch, diagnoseLangfuse),
    },
    {
      provide: SettingsService,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) =>
        new SettingsService(
          new PostgresSettingsStore(connection.db),
          new CredentialCipher(process.env.SETTINGS_ENCRYPTION_KEY),
          process.env,
        ),
    },
  ],
  exports: [SettingsService],
})
export class SettingsModule {}
