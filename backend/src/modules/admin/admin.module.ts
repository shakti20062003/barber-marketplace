import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { OsmImportService } from './osm-import.service.js';

@Module({
  controllers: [AdminController],
  providers: [AdminService, OsmImportService],
})
export class AdminModule {}
