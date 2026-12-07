// Same sample content as the prototype (research-hub.html). Seeded into an empty database.
export const SAMPLE = {
  question: 'Do deception probes detect the model\'s intent, or just evidence in the text?',
  experiments: [
    { id: 1, code: 'EXP-001', title: 'Refusal direction vs. alignment-faking probe', status: 'planned', date: '2026-12-06', links: [],
      details: '- **Model:** Llama-3.1-8B-Instruct\n- **Layers:** 8–24\n- **Dataset:** (to decide)\n\n### Hypothesis\nIf the alignment-faking probe is just picking up refusal, its direction should line up closely with the refusal direction.\n\n### Setup\n1. Difference-of-means refusal direction (Arditi et al.)\n2. Logistic regression probe on the residual stream\n3. Cosine similarity between the two, per layer\n\n### To do\n- [ ] Extract refusal direction\n- [ ] Train probe\n- [ ] Add a refuse-vs-refuse control',
      resultsMd: '' },
  ],
  findings: [],
  papers: [
    { id: 1, title: 'Refusal in Language Models Is Mediated by a Single Direction', venue: 'Arditi et al.', year: '2024', links: ['https://arxiv.org/abs/2406.11717'], status: 'read', tags: 'refusal, steering', sections: { summary: 'Refusal in chat models is controlled by one direction in the residual stream. Removing it stops the model from refusing; adding it makes the model refuse harmless requests.', method: '- Difference of means between activations on harmful and harmless prompts\n- Directional ablation and activation addition\n- Tested across 13 open chat models', limits: 'Example note: is refusal really one direction, or a cone of directions? Later work argues the latter.' } },
    { id: 2, title: 'Auditing Games for Sandbagging Detection', venue: 'UK AISI', status: 'toread', notes: '' },
    { id: 3, title: 'When Lie Detectors Learn Model Identity', venue: 'ICLR 2026', status: 'toread', notes: '' },
    { id: 4, title: 'The Refusal Residue', venue: 'ICML 2026 workshop', status: 'toread', notes: '' },
  ],
  ideas: [
    { id: 1, text: 'Matched honest control model for every sandbagging organism', date: '2026-12-06' },
    { id: 2, text: 'Detect pre-commitment from activations before the CoT starts', date: '2026-12-06' },
  ],
  concepts: [
    { id: 1, name: 'Deception probes', x: 460, y: 300 }, { id: 2, name: 'Refusal direction', x: 200, y: 480 },
    { id: 3, name: 'Alignment faking', x: 160, y: 300 }, { id: 4, name: 'Sandbagging', x: 760, y: 300 },
    { id: 5, name: 'Textual evidence confound', x: 260, y: 130 }, { id: 6, name: 'Model identity confound', x: 680, y: 130 },
  ],
  links: [
    { id: 1, from: 1, to: 3, label: 'detects?' }, { id: 2, from: 1, to: 4, label: 'detects?' },
    { id: 3, from: 2, to: 3, label: 'overlaps?' }, { id: 4, from: 1, to: 5, label: 'confounded by' },
    { id: 5, from: 1, to: 6, label: 'confounded by' },
  ],
};
