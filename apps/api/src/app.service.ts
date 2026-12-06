import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    return 'Dev Assistant API';
  }

  getHealth(): { status: string; service: string } {
    return { status: 'ok', service: 'api' };
  }
}

