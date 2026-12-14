import type {
  AgentBackend,
  AgentRunInput,
  AgentRunResult,
} from '../backend.js';
import {
  cancelCursorAgent,
  runCursorAgent,
} from '../cursor-agent.runner.js';
import type { ModelSelection } from '../cursor-models.js';

export const cursorBackend: AgentBackend = {
  id: 'cursor',
  label: 'Cursor',
  supportsModels: true,

  run(orderId, input: AgentRunInput): Promise<AgentRunResult> {
    return runCursorAgent(orderId, {
      utterance: input.utterance,
      intent: input.intent,
      projectName: input.projectName,
      localPath: input.localPath,
      agentId: input.agentId,
      sessionContextSummary: input.sessionContextSummary,
      projectPolicy: input.projectPolicy,
      skillsBlock: input.skillsBlock,
      mcpsBlock: input.mcpsBlock,
      priorSummaries: input.priorSummaries,
      modelSelection: (input.modelSelection ?? null) as ModelSelection | null,
      attachments: input.attachments,
      onProgress: input.onProgress,
    });
  },

  cancel(orderId: string): Promise<boolean> {
    return cancelCursorAgent(orderId);
  },
};
