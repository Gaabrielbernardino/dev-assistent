import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import type { Order } from '../orders/order.types.js';
import { looksLikeBuildGoal } from './build-planner.js';
import {
  findRecipe,
  parseRecipeUtterance,
  suggestRecipes,
  type RecipeSummary,
} from './build-recipes.js';
import { BuildService } from './build.service.js';
import type { ApplyRecipeDto, BuildGoal, CreateBuildGoalDto } from './build.types.js';
import {
  parseCopyPatternUtterance,
  type CopyPatternAsk,
} from './copy-pattern.js';
import {
  parseMethodologyUtterance,
  type MethodologyAsk,
} from './methodology-ask.js';

export type BuildDetection = {
  isBuildGoal: boolean;
  recipe: {
    query: string;
    recipeId: string | null;
    projectSlug: string | null;
    suggestions: string[];
  } | null;
  copyPattern: CopyPatternAsk | null;
  methodology: MethodologyAsk | null;
};

@Controller('build')
export class BuildController {
  constructor(private readonly buildService: BuildService) {}

  @Post('detect')
  detect(@Body() body: { utterance?: string }): BuildDetection {
    const utterance = body?.utterance ?? '';
    const methodology = parseMethodologyUtterance(utterance);
    if (methodology) {
      return {
        isBuildGoal: false,
        recipe: null,
        copyPattern: null,
        methodology,
      };
    }
    const copyPattern = parseCopyPatternUtterance(utterance);
    if (copyPattern) {
      return { isBuildGoal: false, recipe: null, copyPattern, methodology: null };
    }
    const recipeAsk = parseRecipeUtterance(utterance);
    if (recipeAsk) {
      const recipe = findRecipe(recipeAsk.query);
      return {
        isBuildGoal: false,
        copyPattern: null,
        methodology: null,
        recipe: {
          query: recipeAsk.query,
          recipeId: recipe?.id ?? null,
          projectSlug: recipeAsk.projectSlug,
          suggestions: recipe ? [] : suggestRecipes(recipeAsk.query).map((r) => r.id),
        },
      };
    }
    return {
      isBuildGoal: looksLikeBuildGoal(utterance),
      recipe: null,
      copyPattern: null,
      methodology: null,
    };
  }

  @Post('copy-pattern')
  copyPattern(
    @Body()
    body: CopyPatternAsk & {
      source?: 'voice' | 'text' | 'device';
      workSessionId?: string | null;
    },
  ): Promise<Order> {
    return this.buildService.copyPattern(body);
  }

  @Get('recipes')
  listRecipes(): RecipeSummary[] {
    return this.buildService.listRecipes();
  }

  @Post('recipes/:id/apply')
  applyRecipe(@Param('id') id: string, @Body() body: ApplyRecipeDto): Promise<BuildGoal> {
    return this.buildService.applyRecipe(id, body ?? {});
  }

  @Get('goals')
  list(@Query('projectSlug') projectSlug?: string): Promise<BuildGoal[]> {
    return this.buildService.list(projectSlug);
  }

  @Get('goals/:id')
  getById(@Param('id') id: string): Promise<BuildGoal> {
    return this.buildService.getById(id);
  }

  @Post('goals')
  create(@Body() body: CreateBuildGoalDto): Promise<BuildGoal> {
    return this.buildService.create(body);
  }

  @Post('goals/:id/confirm-plan')
  confirmPlan(@Param('id') id: string): Promise<BuildGoal> {
    return this.buildService.confirmPlan(id);
  }

  @Post('goals/:id/cancel')
  cancel(@Param('id') id: string): Promise<BuildGoal> {
    return this.buildService.cancel(id);
  }

  @Post('goals/:id/advance')
  advance(@Param('id') id: string): Promise<BuildGoal> {
    return this.buildService.advance(id);
  }
}
