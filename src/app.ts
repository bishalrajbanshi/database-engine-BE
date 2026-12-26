import cors from 'cors';
import express, { type Application } from 'express';

export class App {
  private readonly app: Application;

  constructor() {
    this.app = express();
    this.initializeMiddlewares();
    this.initializeRoutes();
  }

  private initializeMiddlewares(): void {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.urlencoded({ extended: true }));
  }

  private initializeRoutes(): void {
    this.app.get('/health', (_req, res) => {
      res.status(200).json({
        success: true,
        message: 'Server is healthy',
      });
    });
  }

  public getApp(): Application {
    return this.app;
  }
}