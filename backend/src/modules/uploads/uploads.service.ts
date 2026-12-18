import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { promises as fsp } from 'fs';
import { extname, join } from 'path';
import { Upload } from './upload.entity';

const ALLOWED = new Set<string>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
]);

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB

@Injectable()
export class UploadsService {
  private readonly dir = join(process.cwd(), 'uploads');

  constructor(@InjectRepository(Upload) private readonly repo: Repository<Upload>) {
    if (!existsSync(this.dir)) mkdirSync(this.dir, { recursive: true });
  }

  async save(file: Express.Multer.File, uploaderId: string): Promise<Upload> {
    if (!file) throw new BadRequestException('No se recibió ningún archivo. Selecciona un archivo e inténtalo de nuevo.');
    if (file.size > MAX_BYTES) throw new BadRequestException('El archivo es demasiado grande. Sube un archivo más pequeño.');
    if (!ALLOWED.has(file.mimetype)) {
      // eslint-disable-next-line no-console
      console.warn('[UploadsService] rejected upload mimetype:', file.mimetype);
      throw new BadRequestException(
        'Ese tipo de archivo no está permitido. Sube un PDF o una imagen (PNG, JPG o WEBP).',
      );
    }
    const id = randomUUID();
    const ext = extname(file.originalname) || '';
    const storageName = `${id}${ext.toLowerCase()}`;
    const dest = join(this.dir, storageName);
    await fsp.writeFile(dest, file.buffer);

    return this.repo.save(this.repo.create({
      id,
      storagePath: storageName,
      originalName: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      uploadedBy: uploaderId,
    }));
  }

  async findById(id: string): Promise<Upload> {
    const u = await this.repo.findOne({ where: { id } });
    if (!u) throw new NotFoundException('No encontramos este archivo.');
    return u;
  }

  absolutePath(u: Upload) {
    return join(this.dir, u.storagePath);
  }
}
