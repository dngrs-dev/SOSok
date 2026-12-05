import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ulid } from "ulid";
import type { Incident, Task } from "../../../../../packages/shared/src/types.js";
import { verifyIncidents } from "../../../../../packages/shared/src/verification/index.js";
import { createMokotowScenario } from "../../../../../packages/shared/src/verification/scenario.js";
import type { IncidentReview } from "../../../../../packages/shared/src/verification/score.js";
import { createIncidentTask, listVolunteerTasks, transitionVolunteerTask, type OperationClock } from "../volunteer/taskLogic.js";
import { StaffDashboard } from "./StaffDashboard.js";
import { staffMessages, type StaffLanguage } from "./i18n.js";

const volunteerId = "demo:volunteer";

function demoClock(deviceId: string): OperationClock {
  let counter = 0;
  return {
    deviceId,
    next: () => ({ opId: ulid(), hlc: [Date.now(), counter++, deviceId].join(":") }),
  };
}

function Demo() {
  const [language, setLanguage] = useState<StaffLanguage>("pl");
  const [now, setNow] = useState(Date.now);
  const [reviews, setReviews] = useState<Map<string, IncidentReview>>(new Map());
  const [tasks, setTasks] = useState<Task[]>([]);
  const staffClock = useRef(demoClock("demo:staff"));
  const volunteerClock = useRef(demoClock(volunteerId));
  const t = staffMessages[language];
  const scenario = useMemo(() => createMokotowScenario(now), [now]);
  const verification = useMemo(() => verifyIncidents({ ...scenario, now, reviews }), [scenario, now, reviews]);

  function assign(incident: Incident, deviceId: string, title: string) {
    const { task } = createIncidentTask({ incident, assigneeDeviceId: deviceId, title }, staffClock.current);
    setTasks((list) => [...list, task]);
  }

  return (
    <div lang={language}>
      <div className="staff-preview">
        <p>{t.demo}</p>
        <label>{t.language}{" "}
          <select value={language} onChange={(event) => {
            const nextLanguage = event.currentTarget.value === "en" ? "en" : "pl";
            document.documentElement.lang = nextLanguage;
            setLanguage(nextLanguage);
          }}>
            <option value="pl">Polski</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <StaffDashboard verification={verification} reports={scenario.reports} resources={scenario.resources}
        tasks={tasks} volunteers={[{ deviceId: volunteerId, name: t.demoVolunteer }]} language={language}
        onReview={(incident, status) => setReviews((previous) => new Map(previous).set(incident.id, status))}
        onAssign={assign}
        onReplay={() => {
          setNow(Date.now());
          setReviews(new Map());
          setTasks([]);
        }}
      />
      <section className="staff-preview">
        <h2>{t.volunteerPreview}</h2>
        {tasks.length === 0 && <p>{t.noTasks}</p>}
        {listVolunteerTasks(tasks, volunteerId).map(({ task }) => (
          <div className="staff-preview__task" key={task.id}>
            <strong>{task.title}</strong>
            <span>{t.taskState[task.state]}</span>
            <button type="button" onClick={() => {
              const action = task.state === "open" ? "take" : "complete";
              setTasks((previous) => previous.map((entry) => entry.id === task.id
                ? transitionVolunteerTask(entry, action, volunteerClock.current)?.task ?? entry
                : entry));
            }}>{task.state === "open" ? t.take : t.done}</button>
          </div>
        ))}
      </section>
    </div>
  );
}

const root = document.getElementById("root");
if (import.meta.env.DEV && root) createRoot(root).render(<Demo />);
