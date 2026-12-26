import 'dotenv/config';
import { createServer, type Server } from 'node:http';
import { App } from './app';

export class ServerBootstrap {
  private readonly port: number;
  private readonly server: Server;

  constructor() {
    this.port = Number(process.env.PORT ?? 3000);

    const app = new App();
    this.server = createServer(app.getApp());
  }

  public start(): void {
    this.server.listen(this.port, () => {
      console.log(`Server listening on port ${this.port}`);
    });

    this.server.on('error', (error) => {
      console.error('Failed to start server:', error);
      process.exit(1);
    });
  }

  public async stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server.close((error) => {
        if (error) {
          return reject(error);
        }

        console.log('Server stopped successfully');
        resolve();
      });
    });
  }
}

const server = new ServerBootstrap();
server.start();