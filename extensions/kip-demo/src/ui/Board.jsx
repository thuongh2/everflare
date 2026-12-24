import React from 'react';
import { cell, dayOf, DAYS, SHIFTS } from './plan.js';
import './board.css';

/** Choose a name, then stamp it onto the shifts. Press a name on the board to take it off. */
export default function Board({ staff, cells, onChange, week, locked, first }) {
  const [who, setWho] = React.useState(first ?? staff[0]?.id);
  const person = staff.find(p => p.id === who) ?? staff[0];
  const name = Object.fromEntries(staff.map(p => [p.id, p.name]));
  const put = (key, id) => {
    const now = cells[key] ?? [];
    onChange({ ...cells, [key]: now.includes(id) ? now.filter(x => x !== id) : [...now, id] });
  };
  return (
    <div className="kip-board">
      {!locked && (
        <div className="kip-names" role="radiogroup" aria-label="Chọn người để xếp ca">
          {staff.map(p => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={person?.id === p.id}
              onClick={() => setWho(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <div className="kip-scroll" tabIndex={0} role="region" aria-label="Bảng ca trong tuần">
        <table>
          <thead>
            <tr>
              <td />
              {DAYS.map((d, i) => (
                <th key={d} scope="col">
                  {d}
                  {week && <small>{dayOf(week, i)}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SHIFTS.map(s => (
              <tr key={s.id} className={`is-${s.id}`}>
                <th scope="row">
                  {s.name}
                  <small>
                    {s.from}h – {s.to}h
                  </small>
                </th>
                {DAYS.map((d, i) => {
                  const key = cell(i, s.id);
                  const on = (cells[key] ?? []).filter(id => name[id]);
                  const free = person && !on.includes(person.id);
                  return (
                    <td key={d} className={on.length ? '' : 'is-empty'}>
                      {on.map(id => (
                        <button
                          key={id}
                          type="button"
                          className="kip-tag"
                          disabled={locked}
                          aria-label={`Bỏ ${name[id]} khỏi ca ${s.name.toLowerCase()} ${d.toLowerCase()}`}
                          onClick={() => put(key, id)}
                        >
                          {name[id]}
                        </button>
                      ))}
                      {!locked && free && (
                        <button
                          type="button"
                          className="kip-add"
                          aria-label={`Xếp ${person.name} vào ca ${s.name.toLowerCase()} ${d.toLowerCase()}`}
                          onClick={() => put(key, person.id)}
                        >
                          <span aria-hidden="true">+ {person.name}</span>
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
