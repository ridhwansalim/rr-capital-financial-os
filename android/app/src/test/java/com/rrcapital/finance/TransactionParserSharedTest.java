package com.rrcapital.finance;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;

public final class TransactionParserSharedTest {
    @Test
    public void parsesBankSmsDebitWithoutRetainingMessageBody() {
        TransactionParserShared.ParsedTransaction result = TransactionParserShared.parse(
            "sms",
            "INR 1,250.50 debited from A/c XX4321 at Coffee House on 06-Oct",
            "HDFC Bank",
            1_791_292_800_000L
        );

        assertNotNull(result);
        assertEquals(1250.50, result.amount, 0.001);
        assertEquals("expense", result.direction);
        assertEquals("debit", result.transactionType);
        assertEquals("Coffee House", result.description);
        assertEquals("HDFC Bank", result.bank);
        assertEquals("4321", result.accountSuffix);
        assertEquals("sms", result.source);
        assertEquals(32, result.id.length());
    }

    @Test
    public void parsesNotificationCreditAndUsesTitleToIdentifyBank() {
        TransactionParserShared.ParsedTransaction result = TransactionParserShared.parse(
            "notification",
            "Rs. 500.00 credited to account ending 7788",
            "ICICI Bank",
            1_791_292_800_000L
        );

        assertNotNull(result);
        assertEquals(500.00, result.amount, 0.001);
        assertEquals("income", result.direction);
        assertEquals("credit", result.transactionType);
        assertEquals("ICICI Bank", result.bank);
        assertEquals("7788", result.accountSuffix);
    }

    @Test
    public void rejectsMessagesWithoutAnUnambiguousMoneyMovement() {
        assertNull(TransactionParserShared.parse("sms", "Your balance is INR 500", 1_791_292_800_000L));
        assertNull(TransactionParserShared.parse("sms", "INR 500 debited and refunded", 1_791_292_800_000L));
        assertNull(TransactionParserShared.parse("sms", "INR 0.00 debited", 1_791_292_800_000L));
    }
}
