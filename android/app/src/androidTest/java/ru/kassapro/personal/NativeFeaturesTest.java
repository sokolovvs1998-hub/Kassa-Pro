package ru.kassapro.personal;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.json.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import java.time.*;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class NativeFeaturesTest {
    private JSONObject database(String plans, String txs) throws Exception {
        return new JSONObject("{\"plans\":"+plans+",\"txs\":"+txs+"}");
    }
    @Test public void reminderUsesNextLocalTimeAcrossMidnightAndDst() {
        ZonedDateTime now = ZonedDateTime.parse("2026-12-02T09:00:00+03:00[Europe/Moscow]");
        assertEquals(now.plusDays(1).toInstant().toEpochMilli(),PaymentReminders.nextTime("09:00",now));
        ZonedDateTime dst = ZonedDateTime.parse("2026-03-28T10:00:00+01:00[Europe/Berlin]");
        assertEquals(ZonedDateTime.parse("2026-03-29T09:00:00+02:00[Europe/Berlin]").toInstant().toEpochMilli(),PaymentReminders.nextTime("09:00",dst));
    }
    @Test public void paymentDatesClampAndShiftAcrossMonth() throws Exception {
        assertEquals(LocalDate.parse("2024-02-29"),PaymentReminders.paymentDate(new JSONObject("{day:31}"),YearMonth.of(2024,2)));
        assertEquals(LocalDate.parse("2026-05-01"),PaymentReminders.paymentDate(new JSONObject("{day:2,shift:before}"),YearMonth.of(2026,5)));
        assertEquals(LocalDate.parse("2026-06-01"),PaymentReminders.paymentDate(new JSONObject("{day:31,shift:after}"),YearMonth.of(2026,5)));
    }
    @Test public void completedShiftedPlanDoesNotNotifyOrMutateHistory() throws Exception {
        JSONObject db=database("[{id:'p',name:'Аренда',type:'exp',day:31,shift:'after',sum:100}]","[]");
        LocalDate today=LocalDate.parse("2026-06-01");
        assertTrue(PaymentReminders.upcoming(db,today));
        db.getJSONArray("txs").put(new JSONObject("{type:'exp',date:'2026-06-01',sum:100,planId:'p',planMonth:'2026-05'}"));
        String before=db.toString();
        assertFalse(PaymentReminders.upcoming(db,today));assertEquals(before,db.toString());
    }
    @Test public void onlyFutureExpenseAndUncompletedObligationsNotify() throws Exception {
        LocalDate today=LocalDate.parse("2026-12-02");
        assertFalse(PaymentReminders.upcoming(database("[]","[{type:'exp',date:'2026-12-02',sum:1},{type:'inc',date:'2026-12-03',sum:1}]"),today));
        assertTrue(PaymentReminders.upcoming(database("[]","[{type:'exp',date:'2026-12-03',sum:1}]"),today));
        JSONObject db=database("[{name:'Карта',type:'exp',day:2,sum:100,lastDone:'2026-12'}]","[]");
        db.put("settings",new JSONObject("{proCreditLines:[{name:' КАРТА ',forecastMinimum:true,used:1000,minimum:100,due:'2026-12-02'}]}"));
        assertFalse(PaymentReminders.upcoming(db,today));
    }
}
