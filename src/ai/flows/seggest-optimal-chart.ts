'use server';

/**
 * @fileOverview An AI agent that suggests the optimal chart type for visualizing financial data.
 *
 * - suggestOptimalChart - A function that suggests the optimal chart type based on input data.
 * - SuggestOptimalChartInput - The input type for the suggestOptimalChart function.
 * - SuggestOptimalChartOutput - The return type for the suggestOptimalChart function.
 */

import {ai} from '@/ai/genkit';
import {z} from 'genkit';

const SuggestOptimalChartInputSchema = z.object({
  dataDescription: z
    .string()
    .describe(
      'A description of the financial data to be visualized, including the type of data, the categories, and any trends or patterns.'
    ),
  dataSample: z
    .string()
    .describe('A sample of the financial data in JSON format.'),
});
export type SuggestOptimalChartInput = z.infer<typeof SuggestOptimalChartInputSchema>;

const SuggestOptimalChartOutputSchema = z.object({
  chartType: z
    .string()
    .describe(
      'The suggested optimal chart type for visualizing the data (e.g., bar chart, pie chart, line chart, scatter plot).'
    ),
  reasoning: z
    .string()
    .describe(
      'The reasoning behind the suggested chart type, explaining why it is the most suitable for the given data.'
    ),
});
export type SuggestOptimalChartOutput = z.infer<typeof SuggestOptimalChartOutputSchema>;

export async function suggestOptimalChart(
  input: SuggestOptimalChartInput
): Promise<SuggestOptimalChartOutput> {
  return suggestOptimalChartFlow(input);
}

const prompt = ai.definePrompt({
  name: 'suggestOptimalChartPrompt',
  input: {schema: SuggestOptimalChartInputSchema},
  output: {schema: SuggestOptimalChartOutputSchema},
  prompt: `You are an expert data visualization consultant. Your goal is to suggest the optimal chart type for visualizing financial data.

You will be given a description of the data and a sample of the data.

Based on this information, you will suggest the most appropriate chart type and explain your reasoning.

Description: {{{dataDescription}}}
Data Sample: {{{dataSample}}}

Consider these chart types:
- Bar chart: good for comparing values across categories
- Pie chart: good for showing proportions of a whole
- Line chart: good for showing trends over time
- Scatter plot: good for showing the relationship between two variables`,
});

const suggestOptimalChartFlow = ai.defineFlow(
  {
    name: 'suggestOptimalChartFlow',
    inputSchema: SuggestOptimalChartInputSchema,
    outputSchema: SuggestOptimalChartOutputSchema,
  },
  async input => {
    const {output} = await prompt(input);
    return output!;
  }
);
