"""
Correct the cash of accounts that traded stocks priced in another currency
before currency conversion existed. See users/repair.py.

    python manage.py repair_currency_charges                # report only, changes nothing
    python manage.py repair_currency_charges --apply        # make the corrections
    python manage.py repair_currency_charges --username sam # one account

Back up the database before running with --apply.
"""
from django.core.management.base import BaseCommand

from users.repair import repair_accounts


class Command(BaseCommand):
    help = 'Correct cash that old trades in another currency moved without converting. Reports only, unless --apply.'

    def add_arguments(self, parser):
        parser.add_argument('--apply', action='store_true', help='Make the corrections. Without it, nothing is changed.')
        parser.add_argument('--username', help='Only this account.')

    def handle(self, *args, **options):
        apply = options['apply']
        reports = repair_accounts(apply=apply, username=options.get('username'))
        corrected = 0
        for report in reports:
            if report.skipped:
                self.stdout.write(self.style.WARNING(f'{report.username}: left alone, {report.skipped}'))
                continue
            if not report.changed:
                continue
            corrected += 1
            self.stdout.write(f'{report.username} ({report.currency})')
            for line in report.lines:
                self.stdout.write(f'  {line}')
            self.stdout.write(
                f'  buying power {report.buying_power_before} -> {report.buying_power_after} '
                f'({report.buying_power_change:+} {report.currency})')
            for pot_id, change in report.pot_changes.items():
                if change:
                    self.stdout.write(f'  copy allocation {pot_id}: {change:+} {report.currency}')

        marked = sum(r.trades_marked for r in reports if not r.skipped)
        if apply:
            self.stdout.write(self.style.SUCCESS(
                f'Corrected {corrected} account(s); marked {marked} trade(s) as settled.'))
        else:
            self.stdout.write(
                f'{corrected} account(s) need a correction ({marked} trade(s) to mark). '
                'Nothing was changed: run again with --apply to make the corrections.')
