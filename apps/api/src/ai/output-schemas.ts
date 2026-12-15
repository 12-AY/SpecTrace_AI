import { analysisOutputSchema, generationOutputSchema } from '@spectrace/shared';
import { zodToJsonSchema } from 'zod-to-json-schema';

/** The JSON Schemas sent to the provider, derived from the Zod schemas that check the reply. */
// `as never`: the library's generic parameter makes the compiler give up on schemas this deep.
const strict = (schema: unknown): object => zodToJsonSchema(schema as never, { target: 'openAi', $refStrategy: 'none' });

export const analysisJsonSchema = (): object => strict(analysisOutputSchema);
export const generationJsonSchema = (count: number): object => strict(generationOutputSchema(count));
