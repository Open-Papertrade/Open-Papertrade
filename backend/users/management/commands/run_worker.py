"""
The background worker: runs the scheduled jobs in users/jobs.py.

    python manage.py run_worker                 # run forever (start it next to the web server)
    python manage.py run_worker --once          # run every job once and exit (for cron)
    python manage.py run_worker --once --job fill_limit_orders

Jobs and how often they run:
    fill_limit_orders           every minute    fill limit orders at the live price; expire old ones
    check_price_alerts          every minute    trigger alerts and email their owners
    process_copy_trades         every minute    fill delayed copy trades that have come due
    finalize_benchmark_runs     every 5 minutes score benchmark runs past their deadline
    take_portfolio_snapshots    every 15 minutes record each trader's value once a day, after 4:30 PM New York

Every job re-checks what it changes, so a job that runs twice (two workers,
or the worker plus cron) doesn't fill or score anything twice. Even so, one
worker is enough. Stop it with Ctrl+C or SIGTERM; it finishes the job it's on.
"""
import logging
import signal
import time

from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections

from users.jobs import JOBS

logger = logging.getLogger('users.worker')


class Command(BaseCommand):
    help = 'Run the background jobs: limit orders, price alerts, copy trades, benchmark runs, snapshots.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true',
                            help='Run each job once, then exit (for cron).')
        parser.add_argument('--job', action='append', choices=sorted(JOBS), metavar='NAME',
                            help=f'Run only this job (repeatable). One of: {", ".join(sorted(JOBS))}.')

    def handle(self, *args, **options):
        names = options['job'] or list(JOBS)
        if options['once']:
            failures = sum(not self._run(name) for name in names)
            if failures:
                raise CommandError(f'{failures} job(s) failed; see the log above.')
            return

        self._stopping = False
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                signal.signal(sig, self._stop)
            except (ValueError, OSError):    # not in the main thread, or not supported here
                pass
        self.stdout.write(f'Worker started: {", ".join(names)}. Ctrl+C to stop.')
        due = {name: 0.0 for name in names}
        while not self._stopping:
            now = time.monotonic()
            for name in names:
                if self._stopping:
                    break
                if now >= due[name]:
                    self._run(name)
                    due[name] = time.monotonic() + JOBS[name][1]
            # Sleep until the next job is due, waking every second to notice a stop.
            wait = max(0.0, min(due.values()) - time.monotonic())
            while wait > 0 and not self._stopping:
                time.sleep(min(wait, 1.0))
                wait -= 1.0
        self.stdout.write('Worker stopped.')

    def _stop(self, signum, frame):
        self._stopping = True

    def _run(self, name: str) -> bool:
        """Run one job. Returns False if it raised."""
        job = JOBS[name][0]
        close_old_connections()
        started = time.monotonic()
        try:
            result = job()
        except Exception:
            logger.exception('worker: job %s failed', name)
            self.stderr.write(self.style.ERROR(f'{name}: failed (see the log)'))
            return False
        finally:
            close_old_connections()
        if result:
            took = time.monotonic() - started
            self.stdout.write(f'{name}: {result} ({took:.1f}s)')
        return True
