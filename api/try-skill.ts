import { trySkillFromBody } from '../src/server/handlers';
import { createPostHandler } from '../src/server/vercelAdapter';

export default createPostHandler(trySkillFromBody);
