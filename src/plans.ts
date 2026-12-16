// Plan finder: «what could you build if the opponent only waited?».
// Stockfish (full strength) chooses the moves; the rules name the goal and
// explain each step; a real reply then checks whether the plan holds.
import { Chess, type Color, type Move } from 'chess.js';
import { classify, cpOf, isSlip } from './analysis';
import { nullMove, replay, sanCa } from './chessca';
import type { Engine } from './engine';
import { goalOf, reasonText, reasons, type Goal } from './position';

export interface PlanStep { move: Move; why: string }
export interface Plan {
  side: Color;
  goal: Goal;
  steps: PlanStep[];
  /** Own plans only: is the first step among the good moves right now? */
  firstIsGood?: boolean;
  /** Own plans only: the rival's real answer to step 1, and whether step 2 still works. */
  reply?: Move;
  holds?: boolean;
}

const STOP = new Set(['mate', 'win', 'outpost', 'seventh', 'file', 'passed']);
const MS = 450;

export async function findPlan(engine: Engine, fen: string, side: Color, you: Color, live: () => boolean): Promise<Plan | null> {
  const turn = fen.split(' ')[1] as Color;
  let pos: string | null = turn === side ? fen : nullMove(fen);
  if (!pos) return null;
  const start = pos;
  const moves: Move[] = [];
  for (let i = 0; i < 4 && pos; i++) {
    const r = await engine.search(pos, { movetime: MS });
    if (!live() || !r.best) break;
    const [m] = replay(pos, [r.best]);
    if (!m) break;
    moves.push(m);
    const goal = goalOf(start, moves, side, you);
    if (goal && (STOP.has(goal.kind) || (goal.kind !== 'improve' && moves.length >= 2))) break;
    if (new Chess(m.after).isGameOver()) break;
    pos = nullMove(m.after);
  }
  if (!live() || !moves.length) return null;
  const goal = goalOf(start, moves, side, you)!;
  const steps = moves.map((move, i) => {
    const next = moves[i + 1];
    // A step that makes the next one possible (e.g. g6 before Ag7) says so.
    const enables = next && !replay(move.before, [next.lan]).length ? `Prepara ${sanCa(next.san)}.` : '';
    return { move, why: reasonText(reasons(move, { you, next: next ?? null }), 1) || enables || 'Prepara el pas següent.' };
  });
  const plan: Plan = { side, goal, steps };

  if (turn === side) {
    // Is step 1 a good move now? Same thinking time for both, so the comparison is fair.
    const best = (await engine.search(fen, { movetime: MS })).lines[0];
    const first = steps[0]!.move;
    const asFirst = best && best.uci[0] === first.lan ? best : (await engine.search(fen, { movetime: MS, searchmoves: [first.lan] })).lines[0];
    if (!live()) return null;
    plan.firstIsGood = !!best && !!asFirst && !isSlip(classify(cpOf(best.score), cpOf(asFirst.score), best.uci[0] === first.lan));
    // The rival will not wait: answer step 1 for real, then test step 2.
    const reply = await engine.search(first.after, { movetime: MS });
    if (!live()) return null;
    const [r] = replay(first.after, reply.best ? [reply.best] : []);
    if (r) {
      plan.reply = r;
      // «Win» under the waiting model may just be a trade once the rival recaptures.
      if (plan.goal.kind === 'win' && steps.length === 1 && r.captured && r.to === first.to)
        plan.goal = { kind: 'trade', title: plan.goal.title.replace(/^Guanyar/, 'Canviar'), why: 'El rival recuperaria la peça: és un canvi. Mira si et deixa millor posició.' };
      const second = steps[1]?.move;
      if (!second) plan.holds = true;
      else {
        const [again] = replay(r.after, [second.lan]);
        if (!again) plan.holds = false;
        else {
          const top = (await engine.search(r.after, { movetime: MS })).lines[0];
          const mine = top && top.uci[0] === second.lan ? top : (await engine.search(r.after, { movetime: MS, searchmoves: [second.lan] })).lines[0];
          plan.holds = !!top && !!mine && !isSlip(classify(cpOf(top.score), cpOf(mine.score), top.uci[0] === second.lan));
        }
      }
    }
  }
  return live() ? plan : null;
}

/** The plan as chat paragraphs. */
export function planText(p: Plan, you: Color): string[] {
  const mine = p.side === you;
  const lines = p.steps.map((s, i) => `${i + 1}. ${sanCa(s.move.san)} — ${s.why.charAt(0).toLowerCase()}${s.why.slice(1)}`);
  const out = [mine ? 'Si el rival només esperés, podries fer:' : 'Si tu no fessis res, el rival faria:', ...lines];
  if (p.goal.why) out.push(p.goal.why);
  if (mine) {
    if (p.firstIsGood === false) out.push(`Compte: començar ara per ${sanCa(p.steps[0]!.move.san)} no és el més precís. Potser cal preparar-ho.`);
    else if (p.firstIsGood) out.push('Comença amb una de les millors jugades.');
    if (p.reply) out.push(p.holds
      ? `El rival no es quedarà quiet: respondria ${sanCa(p.reply.san)}. El pla encara funciona.`
      : `El rival no es quedarà quiet: respondria ${sanCa(p.reply.san)}, i llavors cal adaptar el pla.`);
  } else out.push('Com ho pots impedir?');
  return out;
}
