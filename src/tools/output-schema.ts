import { z } from "zod";

const contentBlockSchema = z.object({
  type: z.literal("text"),
  text: z.string(),
});
const detailsSchema = z.record(z.string(), z.unknown()).nullable();
export const toolOutputSchema = {
  content: z.array(contentBlockSchema),
  details: detailsSchema,
};
