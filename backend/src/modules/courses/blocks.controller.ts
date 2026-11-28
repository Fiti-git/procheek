import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { BlocksService, UpsertBlockDto } from './blocks.service';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';

@Controller()
export class BlocksController {
  constructor(private readonly svc: BlocksService) {}

  // Student: fetch blocks for a module with per-user completion state.
  @UseGuards(AuthGuard('jwt'))
  @Get('modules/:id/blocks')
  async listForStudent(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: any,
  ) {
    const user = req.user as { userId: string };
    return this.svc.listForStudent(id, user.userId);
  }

  // Student: mark one block complete (or submit a question answer).
  @UseGuards(AuthGuard('jwt'))
  @Post('blocks/:id/complete')
  async complete(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { result?: Record<string, unknown> | null },
    @Req() req: any,
  ) {
    const user = req.user as { userId: string };
    return this.svc.markComplete(user.userId, id, body?.result ?? null);
  }

  // Admin: replace all blocks for a module (simple upsert).
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Put('admin/modules/:id/blocks')
  async upsert(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { blocks: UpsertBlockDto[] },
  ) {
    return this.svc.upsertBlocks(id, body?.blocks ?? []);
  }

  // Admin: (re)seed the NOM-002 reference interactive lesson.
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Post('admin/blocks/seed-reference')
  async seedReference() {
    return this.svc.seedReference();
  }

  // Admin: per-course AI rules (layered on top of the global AI policy).
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Get('admin/courses/:id/ai-rules')
  async getCourseAiRules(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.svc.getCourseAiRules(id);
  }

  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(Role.PRINCIPAL_ADMIN)
  @Put('admin/courses/:id/ai-rules')
  async setCourseAiRules(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: { aiRules?: string },
  ) {
    return this.svc.setCourseAiRules(id, body?.aiRules ?? '');
  }
}
