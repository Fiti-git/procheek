import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../../common/roles.decorator';
import { RolesGuard } from '../../common/roles.guard';
import { Role } from '../../common/roles';
import { AiAuthoringService } from './ai-authoring.service';

@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(Role.PRINCIPAL_ADMIN)
@Controller('admin/ai-authoring')
export class AiAuthoringController {
  constructor(private readonly svc: AiAuthoringService) {}

  /**
   * POST { source, topic? } → { blocks: GeneratedBlock[] }.
   * The admin reviews/edits the blocks in the editor before saving.
   */
  @Post('generate')
  async generate(
    @Body() body: { source?: string; topic?: string },
    @Req() req: any,
  ) {
    const blocks = await this.svc.generate(
      body?.source ?? '',
      body?.topic,
      req.user?.userId ?? null,
    );
    return { blocks };
  }
}
